import type { Metadata } from "next";
import "./globals.css";
import { LayoutWrapper } from "@/lib/layout-wrapper";

export const metadata: Metadata = {
  title: "StyleGPT - AI智能文档排版",
  description: "使用AI技术将自然语言格式要求转化为完美排版的Word文档",
  icons: {
    icon: "/favicon.ico",
    shortcut: "/favicon.ico",
    apple: "/favicon.ico",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="antialiased" suppressHydrationWarning>
        <LayoutWrapper>{children}</LayoutWrapper>
      </body>
    </html>
  );
}
