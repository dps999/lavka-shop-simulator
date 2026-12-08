import { useLayoutEffect, useRef } from 'react';
import type { Stage } from './model';

const width = 480;
const height = 208;

type Draw = (x: number, y: number, width: number, height: number, color: string) => void;

function tree(draw: Draw, x: number, y: number, size: number) {
  const block: Draw = (dx, dy, w, h, color) => draw(x + dx * size, y + dy * size, w * size, h * size, color);
  block(5, 11, 3, 10, '#907358');
  block(5, 13, 1, 8, '#b8956a');
  block(2, 0, 9, 2, '#769956');
  block(0, 2, 13, 8, '#769956');
  block(2, 10, 9, 3, '#769956');
  block(3, 1, 7, 2, '#b6cc68');
  block(1, 3, 10, 6, '#97b65d');
  block(2, 3, 5, 3, '#afd275');
  block(8, 8, 3, 2, '#648747');
}

function person(draw: Draw, x: number, y: number, top: string, pants: string, skin: string, hair: string, mirrored = false) {
  const pixel: Draw = (dx, dy, w, h, color) => draw(x + (mirrored ? 18 - dx - w : dx), y + dy, w, h, color);
  pixel(2, 28, 16, 3, '#9ba07c');
  pixel(5, 1, 9, 2, hair);
  pixel(3, 3, 12, 4, hair);
  pixel(5, 6, 10, 7, skin);
  pixel(11, 7, 1, 2, '#413b32');
  pixel(6, 12, 7, 2, skin);
  pixel(4, 14, 11, 10, top);
  pixel(2, 15, 3, 7, top);
  pixel(14, 16, 3, 7, skin);
  pixel(6, 23, 3, 5, pants);
  pixel(11, 23, 3, 7, pants);
  pixel(5, 28, 5, 2, '#43443c');
  pixel(11, 29, 5, 2, '#43443c');
}

function drawScene(ctx: CanvasRenderingContext2D, stage: Stage, customer: boolean, store: number) {
  const rect: Draw = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  rect(0, 0, width, height, '#d7e9c9');
  rect(0, 0, width, 54, '#dbead1');
  rect(0, 102, width, 56, '#a7c27a');
  rect(0, 121, width, 38, '#b3c781');

  rect(375, 22, 24, 24, '#f5ebaf');
  rect(379, 17, 16, 34, '#f5ebaf');
  rect(371, 27, 32, 14, '#f5ebaf');
  for (const [x, y, scale] of [[53, 28, 2], [239, 29, 1], [302, 43, 2], [432, 20, 1]]) {
    rect(x, y + 3 * scale, 27 * scale, 4 * scale, '#eff3d9');
    rect(x + 5 * scale, y, 15 * scale, 7 * scale, '#eff3d9');
    rect(x + 9 * scale, y - 2 * scale, 8 * scale, 5 * scale, '#eff3d9');
  }

  for (const [x, y, w, h] of [[0, 87, 50, 25], [42, 75, 38, 37], [76, 64, 34, 48], [112, 82, 43, 30], [249, 86, 45, 28], [291, 78, 35, 36], [331, 83, 39, 31], [435, 80, 46, 34]]) {
    rect(x, y, w, h, '#bacfa3');
    rect(x + 3, y - 3, w - 6, 3, '#bacfa3');
    for (let at = x + 7; at < x + w - 5; at += 11) {
      rect(at, y + 7, 3, 7, '#cde0ba');
      rect(at, y + 20, 3, 6, '#cbdbb5');
    }
  }

  tree(rect, 24, 81, 3);
  tree(rect, 69, 86, 2);
  tree(rect, 324, 76, 3);
  tree(rect, 379, 62, 4);
  tree(rect, 446, 90, 2);
  for (const [x, y] of [[13, 133], [80, 127], [100, 145], [295, 141], [356, 137], [438, 147], [467, 123], [6, 144]]) {
    rect(x, y, 15, 2, '#91af62');
    rect(x + 3, y - 4, 9, 4, '#a0ba6c');
  }

  rect(0, 151, width, 22, '#d9d3a7');
  rect(0, 169, width, 3, '#c4bb91');
  rect(0, 172, width, 30, '#a7aa91');
  rect(0, 172, width, 3, '#bdbda5');
  for (let x = -6; x < width; x += 38) {
    rect(x, 160, 1, 9, '#c5c095');
    rect(x + 9, 186, 15, 2, '#d6d3ac');
  }
  rect(0, 201, width, 7, '#c9c491');

  const left = stage === 1 ? 108 : 82;
  const shopWidth = stage === 1 ? 158 : 201;
  const top = stage === 1 ? 70 : 61;
  const trim = store === 2 ? '#715e78' : '#3a5748';
  const roof = store === 2 ? '#9c7893' : '#668760';
  const sign = store === 2 ? 'ЛАВКА У ПАРКА' : 'ЛАВКА У ДОМА';
  rect(left - 9, 150, shopWidth + 18, 8, '#a59e76');
  rect(left - 4, 146, shopWidth + 8, 8, '#d8c499');
  rect(left, top + 8, shopWidth, 146 - top - 8, '#bb9365');
  rect(left + 3, top + 8, shopWidth - 6, 146 - top - 10, '#efcc92');
  rect(left + 5, top + 10, shopWidth - 10, 57, '#f2d5a2');
  for (let y = top + 21; y < 145; y += 9) rect(left + 4, y, shopWidth - 8, 1, '#d5af7e');
  rect(left - 5, top + 1, shopWidth + 10, 9, trim);
  rect(left - 1, top - 4, shopWidth + 2, 6, roof);
  rect(left + 5, top - 6, shopWidth - 10, 3, '#a4b586');
  rect(left + 12, top + 12, shopWidth - 24, 15, trim);
  rect(left + 14, top + 14, shopWidth - 28, 11, '#576c4e');
  ctx.fillStyle = '#fff0bd';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 9px monospace';
  ctx.fillText(sign, left + shopWidth / 2, top + 20);

  const windowX = left + 10;
  const windowY = top + 35;
  const windowWidth = shopWidth - 54;
  rect(windowX, windowY, windowWidth, 33, '#6d654e');
  rect(windowX + 3, windowY + 2, windowWidth - 6, 25, '#778d70');
  rect(windowX + 3, windowY + 10, windowWidth - 6, 9, '#637a60');
  for (let x = windowX + 8; x < windowX + windowWidth - 7; x += 8) {
    const color = x % 3 === 0 ? '#dda168' : x % 3 === 1 ? '#d6d28c' : '#bc7360';
    rect(x, windowY + 16, 5, 10, color);
    rect(x + 1, windowY + 14, 3, 2, '#f1d8ac');
  }
  rect(windowX - 3, windowY + 27, windowWidth + 6, 4, '#816446');
  rect(windowX - 3, windowY + 26, windowWidth + 6, 2, '#d7ac72');
  for (let offset = 0; offset < windowWidth + 6; offset += 7) {
    const color = offset % 14 === 0 ? '#bd7159' : '#f5e2af';
    rect(windowX - 3 + offset, windowY - 5, Math.min(7, windowWidth + 6 - offset), 10, color);
  }
  rect(windowX - 3, windowY + 5, windowWidth + 6, 2, '#af8062');
  const doorX = left + shopWidth - 35;
  rect(doorX, windowY + 3, 24, 145 - windowY - 3, trim);
  rect(doorX + 3, windowY + 6, 18, 22, '#96ac8c');
  rect(doorX + 4, windowY + 7, 16, 2, '#c6d6a5');
  rect(doorX + 4, windowY + 18, 16, 1, '#667e68');
  rect(doorX + 4, 139, 16, 3, '#7b8d68');
  rect(doorX + 17, windowY + 29, 2, 2, '#f4d795');
  rect(left + 5, 139, 31, 8, '#826849');
  rect(left + 6, 138, 29, 2, '#c1a076');
  for (let x = left + 8; x < left + 34; x += 5) rect(x, 134, 4, 5, x % 2 ? '#b96755' : '#e5b16b');

  rect(326, 132, 32, 3, '#a1744f');
  rect(326, 137, 32, 3, '#a1744f');
  rect(330, 140, 3, 9, '#7d7357');
  rect(352, 140, 3, 9, '#7d7357');
  rect(402, 141, 13, 13, '#74876c');
  rect(401, 139, 15, 3, '#586f55');
  rect(407, 143, 2, 8, '#95a389');
  rect(303, 105, 3, 43, '#667662');
  rect(300, 103, 9, 4, '#667662');
  rect(301, 107, 7, 5, '#eee4a8');
  rect(300, 111, 9, 2, '#667662');

  person(rect, 431, 128, '#b78171', '#5a6959', '#ecbf96', '#70513e', true);
  if (customer) {
    person(rect, left + 32, 128, '#66967d', '#555b47', '#dba782', '#675945');
    rect(left + 36, 118, 11, 7, '#fbf3d9');
    rect(left + 40, 125, 3, 2, '#fbf3d9');
    rect(left + 39, 121, 5, 1, '#719260');
  } else {
    person(rect, 58, 135, '#e1b467', '#616653', '#e7b290', '#726045');
  }
}

export function Scene({ stage, customer, store }: { stage: Stage; customer: boolean; store: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (ctx) drawScene(ctx, stage, customer, store);
  }, [stage, customer, store]);
  return <canvas ref={ref} width={width} height={height} role="img" aria-label="Пиксельная улица с магазином, покупателями и сквером" />;
}
