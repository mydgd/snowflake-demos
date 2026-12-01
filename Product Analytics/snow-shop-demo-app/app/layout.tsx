import { AgentPopup } from '@/components/agent-popup';
import { AppHeader } from '@/components/app-header';
import { LanguageProvider } from '@/components/language-provider';
import { LiveProvider } from '@/components/live-provider';
import { QueryProvider } from '@/components/query-provider';
import { ThemeProvider } from '@/components/theme-provider';
import { APP_TITLE, LOGO_SRC } from '@/lib/constants';
import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import type { Metadata } from 'next';
import type React from 'react';
import './globals.css';

// Sets the dark class before first paint. Dark is the default unless the user picked light.
// Keep in sync with components/theme-provider.tsx (localStorage key "theme").
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t!=="light"&&!(t==="system"&&!matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export const metadata: Metadata = {
  title: APP_TITLE,
  description: 'Product analytics for the Snow Shop web and mobile store on Snowflake: live clickstream, funnels, metric tree, user flows, forecasting simulation and the CoWork AI agent',
  icons: { icon: LOGO_SRC },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <QueryProvider>
            <LiveProvider>
              <LanguageProvider>
                <AppHeader />
                {children}
                <AgentPopup />
              </LanguageProvider>
            </LiveProvider>
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
