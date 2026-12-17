import { buildSeoMeta } from '../lib/seo';
import { AdminCrawlerPage } from '../pages/admin/AdminPages';

export function meta() {
  return buildSeoMeta({
    title: 'Konsol Admin — Crawler Manager',
    description: 'Pemicuan pipeline crawler OSINT dan riwayat eksekusi RabbitMQ Eval Grand.',
    noindex: true,
  });
}

export default function AdminCrawlerRoute() {
  return <AdminCrawlerPage />;
}
