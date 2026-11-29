// Entry Cloudflare Worker: server.ts memanggil listen(3000); httpServerHandler meneruskan request ke port itu.
import { DurableObject } from 'cloudflare:workers';
import { httpServerHandler } from 'cloudflare:node';
import '../server';

// shortcut: kelas kosong hanya menjaga storage Durable Object lama, hapus lewat migration deleted_classes bila data tidak dibutuhkan.
export class CoreState extends DurableObject {}

export default httpServerHandler({ port: 3000 });
