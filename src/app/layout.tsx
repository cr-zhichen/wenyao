import type { Metadata } from 'next';
import { ColorSchemeScript, MantineProvider, createTheme, mantineHtmlProps } from '@mantine/core';
import './globals.css';

export const metadata: Metadata = {
  title: '问爻',
  description: '物理仿真抛掷铜钱，依周易六爻排卦并呈现本卦与变卦卦辞爻辞。',
};

const theme = createTheme({
  primaryColor: 'dark',
  defaultRadius: 'md',
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  headings: {
    fontFamily:
      '"Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", Georgia, serif',
    fontWeight: '600',
  },
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript defaultColorScheme="light" />
      </head>
      <body>
        <MantineProvider theme={theme} defaultColorScheme="light">
          {children}
        </MantineProvider>
      </body>
    </html>
  );
}
