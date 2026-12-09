import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { THEME_INIT_SCRIPT } from "@/stores/settings";

// Mobile browser chrome matches the app canvas in both themes.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#101113" },
  ],
};

export const metadata: Metadata = {
  title: {
    default: "TaskFlow — projects, tasks and teams in one place",
    template: "%s · TaskFlow",
  },
  description:
    "TaskFlow is a project management workspace with kanban boards, teams, notifications and analytics.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-canvas text-ink-1 antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
