import UIKit
import WebKit

// 类描述：为真机测试应用提供系统入口。
@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

// 类描述：为前台场景建立系统窗口并载入离线回放。
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    /// 方法描述：连接场景时创建应用窗口。
    /// - Parameters:
    ///   - scene: 系统建立的场景。
    ///   - session: 对应的场景会话。
    ///   - connectionOptions: 连接场景时携带的选项。
    /// - Returns: 无返回值。
    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = BatteryPreviewController()
        window.makeKeyAndVisible()
        self.window = window
    }
}

// 类描述：在系统网页视图内展示随包附带的离线测试页面。
final class BatteryPreviewController: UIViewController, WKNavigationDelegate {
    /// 方法描述：配置离线网页视图，由系统管理安全区和键盘。
    /// - Returns: 无返回值。
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        let preview = WKWebView(frame: .zero, configuration: configuration)
        preview.navigationDelegate = self
        preview.translatesAutoresizingMaskIntoConstraints = false
        preview.scrollView.contentInsetAdjustmentBehavior = .never
        preview.scrollView.bounces = false
        view.addSubview(preview)
        NSLayoutConstraint.activate([
            preview.topAnchor.constraint(equalTo: view.topAnchor),
            preview.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            preview.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            preview.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor, constant: 0),
        ])
        view.keyboardLayoutGuide.usesBottomSafeArea = false

        guard let entry = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web") else {
            showLoadError()
            return
        }
        preview.loadFileURL(entry, allowingReadAccessTo: entry.deletingLastPathComponent())
    }

    /// 方法描述：显示离线资源加载失败的原因。
    /// - Returns: 无返回值。
    private func showLoadError() {
        let label = UILabel(frame: .zero)
        label.text = "离线预览资源未能加载。"
        label.accessibilityIdentifier = "offline-preview-error"
        label.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }

    /// 方法描述：在启动页面无法载入时提供可见提示。
    /// - Parameters:
    ///   - webView: 发生失败的网页视图。
    ///   - navigation: 此次页面导航。
    ///   - error: 系统报告的加载错误。
    /// - Returns: 无返回值。
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        showLoadError()
    }
}
