import './globals.css';

export const viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#080808' },
  ],
};

export const metadata = {
  title: { default: 'Zyqentra Labs', template: '%s · Zyqentra Labs' },
  applicationName: 'Zyqentra Labs',
  description: 'Your team and its AI agents on one board, on OpenClaw.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
