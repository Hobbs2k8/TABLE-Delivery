// Links to delivery photos in TABLE's private Drive folder, for the Live view.
//
// Opening one is a request to Google with the photo's file id. The photos are
// private: they open only for someone signed in to a Google account that can
// see TABLE's photo folder. Everyone else sees Google's "request access" page.
// Thumbnails are only loaded when staff turn on photo previews.

const ID = /^[\w-]{10,}$/;

export const isPhotoId = (id) => ID.test(String(id || ''));

// The demo build keeps its made-up photos in this browser and hands out local links instead.
const demoUrl = (id) => (import.meta.env.MODE === 'demo' && globalThis.tableDemo?.photoUrl?.(id)) || '';

/** The photo in Google Drive's viewer. '' for anything that isn't a Drive file id. */
export const photoViewUrl = (id) => demoUrl(id) || (isPhotoId(id) ? `https://drive.google.com/file/d/${encodeURIComponent(id)}/view` : '');

/** A small preview (240 px wide). Loads only with a Google sign-in that can see the photo. */
export const photoThumbUrl = (id, width = 240) => demoUrl(id) || (isPhotoId(id) ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${Math.round(width)}` : '');
