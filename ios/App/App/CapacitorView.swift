import SwiftUI
import UIKit
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        AppViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// The web view's host. It paints the app's own ground (Assets: Ground, cream
/// or near-black with the phone's appearance) behind the page, so nothing
/// flashes white while a page loads or the keyboard moves.
class AppViewController: CAPBridgeViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let ground = UIColor(named: "Ground") ?? .systemBackground
        view.backgroundColor = ground
        webView?.isOpaque = false
        webView?.backgroundColor = ground
        webView?.scrollView.backgroundColor = ground
    }
}
