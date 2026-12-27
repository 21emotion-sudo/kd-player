// swift-tools-version: 5.9
import PackageDescription

// 말앤말 아이폰 통화 도우미 (Capacitor 플러그인 이름 MnmCall) – 스토어 앱 1.0.12
let package = Package(
    name: "MnmCall",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "MnmCall", targets: ["MnmCallPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0"),
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", from: "12.0.0")
    ],
    targets: [
        .target(
            name: "MnmCallPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "FirebaseMessaging", package: "firebase-ios-sdk")
            ],
            path: "ios/Sources/MnmCallPlugin")
    ]
)
