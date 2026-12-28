plugins {
    id("com.android.application") version "9.2.1"
}

abstract class PrepareEditor : DefaultTask() {
    @get:InputDirectory abstract val bundle: DirectoryProperty
    @get:InputFile abstract val sample: RegularFileProperty
    @get:OutputDirectory abstract val output: DirectoryProperty
    @get:Inject abstract val files: FileSystemOperations

    @TaskAction fun copyAssets() {
        val editor = bundle.get().asFile
        check(editor.resolve("manifest.json").isFile && editor.resolve("index.html").isFile) {
            "Incomplete dist/editor. Run pnpm build at the repository root."
        }
        files.sync {
            from(editor) { into("editor") }
            from(sample)
            into(output)
        }
    }
}

androidComponents.onVariants { variant ->
    val prepare = tasks.register<PrepareEditor>("prepare${variant.name.replaceFirstChar { it.uppercase() }}Editor") {
        bundle.set(rootProject.file("../../dist/editor"))
        sample.set(rootProject.file("../../fixtures/roundtrip.md"))
    }
    variant.sources.assets!!.addGeneratedSourceDirectory(prepare, PrepareEditor::output)
}

android {
    namespace = "dev.muyu.android"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.muyu.android"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildFeatures.viewBinding = true
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.activity:activity:1.11.0")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.4")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
}
