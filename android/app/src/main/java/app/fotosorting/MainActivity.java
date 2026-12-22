package app.fotosorting;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.util.Log;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Fotosorting Android shell: a WebView with the web app from the APK's assets,
 * plus a bridge to one folder on the disk through the Storage Access Framework.
 * The folder is picked once; its permission is persisted, so the app keeps the
 * access across restarts (the web version in Chrome loses it, PHOTOS D-022).
 *
 * Web code reaches the bridge as window.FotosortingNative; site/native-shim.js
 * turns it into the File System Access API, so the same pages run on the web
 * and in the app. Files are read through https://HOST/disk/<relative path>.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String EXT_AUTHORITY = "com.android.externalstorage.documents";
    private static final int REQ_PICK = 41;
    private static final int REQ_MIC = 42;
    private static final int REQ_FILES = 43;
    private ValueCallback<Uri[]> pendingFiles = null;
    private static final String[] DOC_COLUMNS = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED
    };

    private WebView web;
    private SharedPreferences prefs;
    private int pendingPick = 0;
    private PermissionRequest pendingMic = null;
    // read from the JavaBridge thread and from WebView's IO threads at the same time
    private final Map<String, String> idCache = new ConcurrentHashMap<>();
    /** Largest file the second read path (the bridge) hands over in one piece. */
    private static final long MAX_BRIDGE_READ = 24L * 1024 * 1024;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("disk", MODE_PRIVATE);
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        final WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (HOST.equals(url.getHost()) && path != null && path.startsWith("/disk/")) {
                    return serveDisk(path.substring("/disk/".length()), request.getRequestHeaders());
                }
                return assets.shouldInterceptRequest(url);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> handlePermission(request));
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = callback;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("image/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(Intent.createChooser(i, null), REQ_FILES);
                } catch (Exception e) {
                    pendingFiles = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "FotosortingNative");

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl("https://" + HOST + "/assets/" + BuildConfig.START_PAGE);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    /* ---------------- the folder ---------------- */

    private Uri tree() {
        String t = prefs.getString("tree", null);
        return t == null ? null : Uri.parse(t);
    }

    private boolean hasAccess() {
        Uri tree = tree();
        if (tree == null) return false;
        List<UriPermission> list = getContentResolver().getPersistedUriPermissions();
        for (UriPermission p : list) {
            if (p.getUri().equals(tree) && p.isReadPermission() && p.isWritePermission()) return true;
        }
        return false;
    }

    private static String clean(String rel) {
        if (rel == null) return "";
        String r = rel.replace('\\', '/');
        while (r.startsWith("/")) r = r.substring(1);
        while (r.endsWith("/")) r = r.substring(0, r.length() - 1);
        if (r.contains("..")) throw new IllegalArgumentException("bad path");
        return r;
    }

    private Cursor queryDoc(Uri tree, String docId) {
        try {
            return getContentResolver().query(DocumentsContract.buildDocumentUriUsingTree(tree, docId), DOC_COLUMNS, null, null, null);
        } catch (Exception e) {
            return null;
        }
    }

    private String findChild(Uri tree, String parentId, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId);
        try (Cursor c = getContentResolver().query(children, DOC_COLUMNS, null, null, null)) {
            if (c == null) return null;
            while (c.moveToNext()) {
                if (name.equals(c.getString(1))) return c.getString(0);
            }
        } catch (Exception e) {
            return null;
        }
        return null;
    }

    /** Document id for a path relative to the picked folder, or null if it does not exist. */
    private String docId(String rel) throws Exception {
        Uri tree = tree();
        if (tree == null) throw new IllegalStateException("No folder picked");
        String rootId = DocumentsContract.getTreeDocumentId(tree);
        rel = clean(rel);
        if (rel.isEmpty()) return rootId;
        String cached = idCache.get(rel);
        if (cached != null) return cached;
        String id = null;
        if (EXT_AUTHORITY.equals(tree.getAuthority())) {
            String guess = rootId.endsWith(":") ? rootId + rel : rootId + "/" + rel;
            try (Cursor c = queryDoc(tree, guess)) {
                if (c != null && c.moveToFirst()) id = guess;
            } catch (Exception e) {
                id = null;
            }
        }
        if (id == null) {
            String cur = rootId;
            for (String seg : rel.split("/")) {
                cur = findChild(tree, cur, seg);
                if (cur == null) return null;
            }
            id = cur;
        }
        idCache.put(rel, id);
        return id;
    }

    private Uri docUri(String rel) throws Exception {
        String id = docId(rel);
        return id == null ? null : DocumentsContract.buildDocumentUriUsingTree(tree(), id);
    }

    private static String parentOf(String rel) {
        int i = rel.lastIndexOf('/');
        return i < 0 ? "" : rel.substring(0, i);
    }

    private static String nameOf(String rel) {
        int i = rel.lastIndexOf('/');
        return i < 0 ? rel : rel.substring(i + 1);
    }

    private static String mimeFor(String name) {
        int dot = name.lastIndexOf('.');
        String ext = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (m != null) return m;
        switch (ext) {
            case "webm": return "audio/webm";
            case "json": return "application/json";
            case "txt": return "text/plain";
            default: return "application/octet-stream";
        }
    }

    private static JSONObject err(Exception e, String name) {
        JSONObject o = new JSONObject();
        try {
            JSONObject x = new JSONObject();
            x.put("name", name);
            x.put("message", e.getClass().getSimpleName() + ": " + e.getMessage());
            o.put("error", x);
        } catch (Exception ignored) { }
        return o;
    }

    /* ---------------- files for the WebView: https://HOST/disk/<path> ---------------- */

    private WebResourceResponse serveDisk(String rel, Map<String, String> headers) {
        Map<String, String> out = new HashMap<>();
        out.put("Cache-Control", "no-store");
        out.put("Accept-Ranges", "bytes");
        try {
            String id = docId(rel);
            if (id == null) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", out, new ByteArrayInputStream(new byte[0]));
            }
            Uri uri = DocumentsContract.buildDocumentUriUsingTree(tree(), id);
            long size = -1;
            try (Cursor c = queryDoc(tree(), id)) {
                if (c != null && c.moveToFirst() && !c.isNull(3)) size = c.getLong(3);
            }
            InputStream in = getContentResolver().openInputStream(uri);
            String mime = mimeFor(nameOf(clean(rel)));
            String range = null;
            if (headers != null) {
                for (Map.Entry<String, String> h : headers.entrySet()) {
                    if ("range".equalsIgnoreCase(h.getKey())) range = h.getValue();
                }
            }
            if (range != null && size > 0 && range.startsWith("bytes=")) {
                String[] p = range.substring(6).split("-", 2);
                long start = p[0].isEmpty() ? 0 : Long.parseLong(p[0].trim());
                long end = (p.length < 2 || p[1].trim().isEmpty()) ? size - 1 : Math.min(Long.parseLong(p[1].trim()), size - 1);
                if (start > end || start >= size) {
                    in.close();
                    out.put("Content-Range", "bytes */" + size);
                    return new WebResourceResponse(mime, null, 416, "Range Not Satisfiable", out, new ByteArrayInputStream(new byte[0]));
                }
                long skipped = 0;
                while (skipped < start) {
                    long n = in.skip(start - skipped);
                    if (n <= 0) break;
                    skipped += n;
                }
                out.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
                out.put("Content-Length", String.valueOf(end - start + 1));
                return new WebResourceResponse(mime, null, 206, "Partial Content", out, new LimitedStream(in, end - start + 1));
            }
            if (size >= 0) out.put("Content-Length", String.valueOf(size));
            return new WebResourceResponse(mime, null, 200, "OK", out, in);
        } catch (Exception e) {
            Log.w("Fotosorting", "serveDisk " + rel, e);
            return new WebResourceResponse("text/plain", "utf-8", 503, "Not Readable", out,
                    new ByteArrayInputStream((e.getClass().getSimpleName() + ": " + e.getMessage()).getBytes()));
        }
    }

    /** Stream that ends after a number of bytes (for range answers). */
    private static final class LimitedStream extends InputStream {
        private final InputStream in;
        private long left;

        LimitedStream(InputStream in, long left) { this.in = in; this.left = left; }

        @Override public int read() throws java.io.IOException {
            if (left <= 0) return -1;
            int b = in.read();
            if (b >= 0) left--;
            return b;
        }

        @Override public int read(byte[] buf, int off, int len) throws java.io.IOException {
            if (left <= 0) return -1;
            int n = in.read(buf, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override public void close() throws java.io.IOException { in.close(); }
    }

    /* ---------------- pick the folder once ---------------- */

    private void startPick(int cb) {
        pendingPick = cb;
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try {
            startActivityForResult(i, REQ_PICK);
        } catch (Exception e) {
            finishPick(false, null, e.getMessage());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILES) {
            ValueCallback<Uri[]> cb = pendingFiles;
            pendingFiles = null;
            if (cb == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int k = 0; k < n; k++) result[k] = data.getClipData().getItemAt(k).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            cb.onReceiveValue(result);
            return;
        }
        if (requestCode != REQ_PICK) return;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            finishPick(false, null, "cancelled");
            return;
        }
        Uri uri = data.getData();
        try {
            ContentResolver r = getContentResolver();
            r.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            for (UriPermission p : r.getPersistedUriPermissions()) {
                if (!p.getUri().equals(uri)) {
                    try {
                        r.releasePersistableUriPermission(p.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    } catch (Exception ignored) { }
                }
            }
            prefs.edit().putString("tree", uri.toString()).apply();
            idCache.clear();
            finishPick(true, rootName(), null);
        } catch (Exception e) {
            finishPick(false, null, e.getMessage());
        }
    }

    private String rootName() {
        Uri tree = tree();
        if (tree == null) return "";
        try (Cursor c = queryDoc(tree, DocumentsContract.getTreeDocumentId(tree))) {
            if (c != null && c.moveToFirst()) return c.getString(1);
        } catch (Exception ignored) { }
        return "";
    }

    private void finishPick(boolean ok, String name, String error) {
        int cb = pendingPick;
        pendingPick = 0;
        JSONObject o = new JSONObject();
        try {
            o.put("ok", ok);
            if (name != null) o.put("name", name);
            if (error != null) o.put("error", error);
        } catch (Exception ignored) { }
        final String js = "window.__fsNativeDone && window.__fsNativeDone(" + cb + "," + o + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    /* ---------------- microphone for the web page ---------------- */

    private void handlePermission(PermissionRequest request) {
        boolean audio = false;
        for (String res : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) audio = true;
        }
        if (!audio) {
            request.deny();
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            pendingMic = request;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_MIC || pendingMic == null) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            pendingMic.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            pendingMic.deny();
        }
        pendingMic = null;
    }

    /* ---------------- bridge for the web code ---------------- */

    private final class Bridge {
        @JavascriptInterface
        public boolean hasAccess() {
            return MainActivity.this.hasAccess();
        }

        @JavascriptInterface
        public void pickFolder(final int cb) {
            runOnUiThread(() -> startPick(cb));
        }

        @JavascriptInterface
        public String rootInfo() {
            JSONObject o = new JSONObject();
            try {
                o.put("ok", tree() != null);
                o.put("name", rootName());
                o.put("access", MainActivity.this.hasAccess());
                Uri t = tree();
                if (t != null) o.put("tree", t.toString());
            } catch (Exception ignored) { }
            return o.toString();
        }

        @JavascriptInterface
        public String list(String rel) {
            try {
                String id = docId(rel);
                if (id == null) return err(new Exception("not found: " + rel), "NotFoundError").toString();
                Uri tree = tree();
                String base = clean(rel);
                JSONArray arr = new JSONArray();
                Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id);
                try (Cursor c = getContentResolver().query(children, DOC_COLUMNS, null, null, null)) {
                    if (c == null) return err(new Exception("cannot list " + rel), "NotReadableError").toString();
                    while (c.moveToNext()) {
                        String name = c.getString(1);
                        boolean dir = DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2));
                        JSONObject e = new JSONObject();
                        e.put("name", name);
                        e.put("dir", dir);
                        e.put("size", c.isNull(3) ? 0 : c.getLong(3));
                        e.put("mtime", c.isNull(4) ? 0 : c.getLong(4));
                        arr.put(e);
                        String cid = c.getString(0);
                        if (cid != null && name != null) idCache.put(base.isEmpty() ? name : base + "/" + name, cid);
                    }
                }
                JSONObject o = new JSONObject();
                o.put("entries", arr);
                return o.toString();
            } catch (Exception e) {
                return err(e, "NotReadableError").toString();
            }
        }

        /**
         * The second way to read a file (the first is https://HOST/disk/<path>): the bytes as base64.
         * start and len -1: the whole file. Used when the first way fails on a device.
         */
        @JavascriptInterface
        public String read(String rel, double startD, double lenD) {
            try {
                Uri uri = docUri(rel);
                if (uri == null) return err(new Exception("not found: " + rel), "NotFoundError").toString();
                ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(uri, "r");
                if (pfd == null) return err(new Exception("cannot open " + rel), "NotReadableError").toString();
                long size = pfd.getStatSize();
                try (FileInputStream in = new ParcelFileDescriptor.AutoCloseInputStream(pfd)) {
                    long start = startD > 0 ? (long) startD : 0;
                    long want = lenD >= 0 ? (long) lenD : (size >= 0 ? size - start : MAX_BRIDGE_READ + 1);
                    if (size >= 0 && start + want > size) want = Math.max(0, size - start);
                    if (want > MAX_BRIDGE_READ) {
                        return err(new Exception("too large for the bridge: " + rel + " (" + want + " bytes)"), "NotReadableError").toString();
                    }
                    if (start > 0) {
                        try {
                            in.getChannel().position(start);
                        } catch (Exception seekFailed) {
                            long done = 0;
                            while (done < start) {
                                long n = in.skip(start - done);
                                if (n <= 0) break;
                                done += n;
                            }
                        }
                    }
                    byte[] buf = new byte[(int) want];
                    int off = 0;
                    while (off < buf.length) {
                        int n = in.read(buf, off, buf.length - off);
                        if (n < 0) break;
                        off += n;
                    }
                    JSONObject o = new JSONObject();
                    o.put("size", size);
                    o.put("data", Base64.encodeToString(buf, 0, off, Base64.NO_WRAP));
                    return o.toString();
                }
            } catch (Exception e) {
                Log.w("Fotosorting", "read " + rel, e);
                return err(e, "NotReadableError").toString();
            }
        }

        @JavascriptInterface
        public String stat(String rel) {
            try {
                JSONObject o = new JSONObject();
                String id = docId(rel);
                if (id == null) {
                    o.put("exists", false);
                    return o.toString();
                }
                try (Cursor c = queryDoc(tree(), id)) {
                    if (c == null || !c.moveToFirst()) {
                        idCache.remove(clean(rel));
                        o.put("exists", false);
                        return o.toString();
                    }
                    o.put("exists", true);
                    o.put("name", c.getString(1));
                    o.put("dir", DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2)));
                    o.put("size", c.isNull(3) ? 0 : c.getLong(3));
                    o.put("mtime", c.isNull(4) ? 0 : c.getLong(4));
                }
                return o.toString();
            } catch (Exception e) {
                return err(e, "NotReadableError").toString();
            }
        }

        private String create(String rel, String mime) {
            try {
                String r = clean(rel);
                Uri parent = docUri(parentOf(r));
                if (parent == null) return err(new Exception("folder missing for " + r), "NotFoundError").toString();
                Uri made = DocumentsContract.createDocument(getContentResolver(), parent, mime, nameOf(r));
                if (made == null) return err(new Exception("could not create " + r), "NotAllowedError").toString();
                idCache.put(r, DocumentsContract.getDocumentId(made));
                return "{\"ok\":true}";
            } catch (Exception e) {
                return err(e, "NotAllowedError").toString();
            }
        }

        @JavascriptInterface
        public String createFile(String rel) {
            return create(rel, mimeFor(nameOf(clean(rel))));
        }

        @JavascriptInterface
        public String mkdir(String rel) {
            return create(rel, DocumentsContract.Document.MIME_TYPE_DIR);
        }

        @JavascriptInterface
        public String write(String rel, String base64) {
            try {
                Uri uri = docUri(rel);
                if (uri == null) {
                    String made = createFile(rel);
                    if (made.contains("\"error\"")) return made;
                    uri = docUri(rel);
                }
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                try (OutputStream os = getContentResolver().openOutputStream(uri, "wt")) {
                    if (os == null) return err(new Exception("cannot write " + rel), "NotAllowedError").toString();
                    os.write(data);
                }
                JSONObject o = new JSONObject();
                o.put("ok", true);
                o.put("size", data.length);
                return o.toString();
            } catch (Exception e) {
                return err(e, "NotAllowedError").toString();
            }
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface
        public void setImmersive(final boolean on) {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 30) {
                    WindowInsetsController c = getWindow().getInsetsController();
                    if (c == null) return;
                    if (on) {
                        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                        c.hide(WindowInsets.Type.systemBars());
                    } else {
                        c.show(WindowInsets.Type.systemBars());
                    }
                }
            });
        }

        @JavascriptInterface
        public void shareText(final String text) {
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(send, null));
            });
        }

        @JavascriptInterface
        public void copyText(String text) {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Fotosorting", text));
        }

        @JavascriptInterface
        public String appInfo() {
            JSONObject o = new JSONObject();
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                o.put("package", getPackageName());
                o.put("version", pi.versionName);
                o.put("sdk", Build.VERSION.SDK_INT);
                o.put("model", Build.MODEL);
            } catch (Exception ignored) { }
            return o.toString();
        }
    }
}
