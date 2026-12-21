plugins {
    id("com.android.application")
}

android {
    namespace = "app.fotosorting"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.fotosorting"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "0.1-local"
    }

    // A fixed key keeps updates installable over her app (and its disk access).
    // It is never in the repository: GitHub hands it to the build as a secret.
    val storePath = System.getenv("SIGN_STORE")
    signingConfigs {
        if (storePath != null) {
            create("release") {
                storeFile = file(storePath)
                storePassword = System.getenv("SIGN_STORE_PASSWORD")
                keyAlias = System.getenv("SIGN_KEY_ALIAS") ?: "fotosorting"
                keyPassword = System.getenv("SIGN_KEY_PASSWORD") ?: System.getenv("SIGN_STORE_PASSWORD")
            }
        }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            if (storePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    // "app" is her app "Meine Bilder"; "check" was the tablet check of 21.12.2026
    flavorDimensions += "kind"
    productFlavors {
        create("app") {
            dimension = "kind"
            resValue("string", "app_name", "Meine Bilder")
            buildConfigField("String", "START_PAGE", "\"www/app/index.html\"")
        }
        create("check") {
            dimension = "kind"
            applicationIdSuffix = ".check"
            resValue("string", "app_name", "Tablet Check")
            buildConfigField("String", "START_PAGE", "\"www/check/index.html\"")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
