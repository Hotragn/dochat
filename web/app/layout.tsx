import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "DocChat", template: "%s · DocChat" },
  description: "Ask your own documents questions in plain language. Every answer quotes the page it came from, and DocChat says so when the answer isn't there.",
  applicationName: "DocChat",
};

export const viewport: Viewport = { themeColor: "#f8f6f1", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-sheet focus:px-3 focus:py-2 focus:text-ink focus:shadow">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
