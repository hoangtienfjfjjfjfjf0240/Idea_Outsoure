import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import "./globals.css";

export const metadata: Metadata = {
  title: "QC Resize",
  description: "Quy trình kiểm tra, duyệt, resize và xuất NMS cho video creative"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>
        <div className="app-shell">
          <Navbar />
          <main className="main">{children}</main>
        </div>
      </body>
    </html>
  );
}
