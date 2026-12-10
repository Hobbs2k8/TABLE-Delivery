// Demo only: made-up "delivery photos", drawn in the browser (a door, a step,
// a few grocery bags), so the demo never ships a picture of a real home.

const DOORS = ['#7a4b2a', '#2f5d8a', '#3d6b45', '#8a2f3a', '#5b5b5b'];
const WALLS = ['#d9cbb3', '#c9d3d9', '#e3d7c8', '#d2d9c4', '#e6e0d6'];

function draw(variant = 0) {
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 360;
  const g = c.getContext('2d');
  g.fillStyle = WALLS[variant % WALLS.length];
  g.fillRect(0, 0, 480, 360);
  g.fillStyle = DOORS[variant % DOORS.length];
  g.fillRect(170, 30, 140, 230);
  g.fillStyle = '#e8c35a';
  g.beginPath();
  g.arc(290, 150, 7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#9a9a94';
  g.fillRect(60, 260, 360, 30);
  g.fillStyle = '#7d7d77';
  g.fillRect(0, 290, 480, 70);
  const bags = 2 + (variant % 3);
  for (let i = 0; i < bags; i++) {
    const x = 120 + i * 70;
    g.fillStyle = i % 2 ? '#f2efe6' : '#c9a46b';
    g.fillRect(x, 190, 56, 72);
    g.strokeStyle = 'rgba(0,0,0,.25)';
    g.lineWidth = 3;
    g.strokeRect(x, 190, 56, 72);
    g.beginPath();
    g.arc(x + 28, 192, 14, Math.PI, 0);
    g.stroke();
    g.fillStyle = '#3a8a3a';
    g.fillRect(x + 8, 178, 12, 14);
    g.fillStyle = '#d24a2a';
    g.fillRect(x + 30, 182, 14, 10);
  }
  g.fillStyle = 'rgba(0,0,0,.55)';
  g.fillRect(0, 330, 480, 30);
  g.fillStyle = '#fff';
  g.font = '15px system-ui, sans-serif';
  g.fillText('Demo photo: bags at the door', 12, 350);
  return c;
}

const cache = new Map();

/** A JPEG as base64 (no "data:" prefix), the way the driver app sends photos. */
export function samplePhotoBase64(variant = 0) {
  const v = variant % 5;
  if (!cache.has(v)) cache.set(v, draw(v).toDataURL('image/jpeg', 0.6).split(',')[1]);
  return cache.get(v);
}

/** The same picture as a File, as if the driver took it with the camera. */
export function samplePhotoFile(variant = Math.floor(Math.random() * 5)) {
  return new Promise((resolve) => draw(variant).toBlob((b) => resolve(new File([b], 'delivery.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.8));
}
