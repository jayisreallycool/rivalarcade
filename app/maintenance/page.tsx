import type { Metadata } from 'next';
import Construction from './Construction';

export const metadata: Metadata = { title: 'RivalArcade — Under construction', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default function MaintenancePage() {
  return <Construction />;
}
