// Descarga Clash Display y Switzer desde Fontshare a assets/fonts/.
// La ITF Free Font License permite alojarlas en el sitio propio, pero no en un repositorio
// público: por eso no se versionan y el despliegue (static.yml) y los E2E las bajan aquí.
//
// Modos de fallo cubiertos (todos terminan con exit 1, sin degradar en silencio):
// - La API no responde, tarda más de 20 s, redirige o devuelve un estado distinto de 200.
// - La API mezcla otras familias o itálicas en la respuesta (pasa al pedir varios pesos):
//   se filtra por familia y estilo normal, y debe quedar exactamente un bloque.
// - El bloque no declara el peso pedido.
// - La URL del archivo apunta a un host distinto de cdn.fontshare.com.
// - El archivo pesa más de 200 KB, no es WOFF2 o su SHA-256 no coincide con el fijado.
//   Si Fontshare actualiza una fuente, el despliegue falla: revisar el archivo nuevo y
//   actualizar su hash aquí.
// Uso: npm run fonts

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

const FONTS = [
    { slug: 'clash-display', family: 'Clash Display', file: 'ClashDisplay' },
    { slug: 'switzer', family: 'Switzer', file: 'Switzer' },
];
const WEIGHTS = [400, 500, 600];
const SHA256 = {
    'ClashDisplay-400': '6508dfc1a8e9623e4d0b520cb6dad09d34ec4af446468eb9d5dd8c1a4792a126',
    'ClashDisplay-500': '6de911fc824613ef7325c617b359262bedba2dd6499e7e93794fc9414ca24960',
    'ClashDisplay-600': 'e748ea11c49f39ae2375dce4fbda8dc971c5ca8b64ac8a838b5daba96f61a10a',
    'Switzer-400': 'ddd9595560c35725e00d01667ce9bee519d245620e610844f0dd149df10b5d5f',
    'Switzer-500': '7393d1abac009ede0da9f95d6c83479a08d798e28d3509575e02fb1d2346866f',
    'Switzer-600': 'd6497c264dbf70ae51add5103b6c7553dadff334b5853d09adf8c9f1c63ad36b',
};
const MAX_BYTES = 200_000;
const OUT = new URL('../assets/fonts/', import.meta.url);

async function get(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' });
    if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
    return res;
}

await mkdir(OUT, { recursive: true });
for (const { slug, family, file } of FONTS) {
    for (const w of WEIGHTS) {
        const name = `${file}-${w}`;
        const css = await (await get(`https://api.fontshare.com/v2/css?f[]=${slug}@${w}`)).text();
        const blocks = css
            .split('@font-face')
            .filter(
                (b) => b.includes(`font-family: '${family}'`) && b.includes('font-style: normal')
            );
        if (blocks.length !== 1) throw new Error(`${name}: ${blocks.length} bloques`);
        if (!blocks[0].includes(`font-weight: ${w};`)) throw new Error(`${name}: peso distinto`);
        const src = blocks[0].match(/url\('(\/\/cdn\.fontshare\.com\/[^'")\s]+\.woff2)'\)/)?.[1];
        if (!src) throw new Error(`${name}: sin URL woff2`);
        const url = new URL(`https:${src}`);
        if (url.hostname !== 'cdn.fontshare.com' || url.username || url.password) {
            throw new Error(`${name}: host inesperado ${url.host}`);
        }
        const buf = Buffer.from(await (await get(url)).arrayBuffer());
        if (buf.length > MAX_BYTES) throw new Error(`${name}: ${buf.length} B, demasiado grande`);
        if (buf.toString('latin1', 0, 4) !== 'wOF2') throw new Error(`${name}: no es WOFF2`);
        const hash = createHash('sha256').update(buf).digest('hex');
        if (hash !== SHA256[name]) throw new Error(`${name}: SHA-256 ${hash} no coincide`);
        await writeFile(new URL(`${name}.woff2`, OUT), buf);
        console.log(`ok ${name}.woff2 (${buf.length} B)`);
    }
}
