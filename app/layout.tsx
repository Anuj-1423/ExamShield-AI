import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Examflow — Assessment workspace',
  description: 'A secure, browser-first online examination prototype.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
