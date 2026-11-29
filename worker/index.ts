// Entry Cloudflare Worker: server.ts memanggil listen(3000); httpServerHandler meneruskan request ke port itu.
import { httpServerHandler } from 'cloudflare:node';
import '../server';

export default httpServerHandler({ port: 3000 });
