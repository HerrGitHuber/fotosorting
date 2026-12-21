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

    // "check" is the tablet check (its own app next to the real one later)
    flavorDimensions += "kind"
    productFlavors {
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
