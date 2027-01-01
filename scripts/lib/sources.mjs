// Free-source search adapters. Each returns normalized candidates:
// { source, type, id, title, creator, source_url, download_url, license, tags, width, height, duration, attribution }
// `f` is an injectable fetch (tests use a fake). Keys come from env: PIXABAY_API_KEY, PEXELS_API_KEY, FREESOUND_API_KEY.
import './keys.mjs';
const need = (env, k) => { if (!env[k]) throw new Error(`${k} not set. Add it to .env (free key — see docs/guide.md "Free API keys").`); return env[k]; };
const json = async (f, url, init) => { const r = await f(url, init); if (!r.ok) throw new Error(`${new URL(url).host} -> HTTP ${r.status}`); return r.json(); };

export const sources = {
  async pixabay({ query, type = 'image', limit = 10 }, { f = fetch, env = process.env } = {}) {
    const key = need(env, 'PIXABAY_API_KEY');
    const q = new URLSearchParams({ key, q: query, per_page: String(Math.max(3, limit)) });
    if (type === 'video') {
      const d = await json(f, `https://pixabay.com/api/videos/?${q}&video_type=film`);   // no cartoons
      return d.hits.slice(0, limit).map((h) => {
        const v = h.videos.large?.url ? h.videos.large : h.videos.medium;
        return { source: 'pixabay', type: 'video', id: `pixabay-v${h.id}`, title: h.tags, creator: h.user, source_url: h.pageURL, download_url: v.url, license: 'pixabay', tags: h.tags.split(', '), width: v.width, height: v.height, duration: h.duration };
      });
    }
    q.set('image_type', 'photo');
    const d = await json(f, `https://pixabay.com/api/?${q}`);
    return d.hits.slice(0, limit).map((h) => ({ source: 'pixabay', type: 'image', id: `pixabay-i${h.id}`, title: h.tags, creator: h.user, source_url: h.pageURL, download_url: h.largeImageURL, license: 'pixabay', tags: h.tags.split(', '), width: h.imageWidth, height: h.imageHeight }));
  },

  async pexels({ query, type = 'image', limit = 10 }, { f = fetch, env = process.env } = {}) {
    const headers = { Authorization: need(env, 'PEXELS_API_KEY') };
    const q = new URLSearchParams({ query, per_page: String(limit) });
    if (type === 'video') {
      const d = await json(f, `https://api.pexels.com/videos/search?${q}`, { headers });
      return d.videos.map((v) => {
        const file = v.video_files.filter((x) => x.file_type === 'video/mp4').sort((a, b) => b.width - a.width)[0];
        return { source: 'pexels', type: 'video', id: `pexels-v${v.id}`, title: query, creator: v.user.name, source_url: v.url, download_url: file.link, license: 'pexels', tags: query.split(' '), width: file.width, height: file.height, duration: v.duration };
      });
    }
    const d = await json(f, `https://api.pexels.com/v1/search?${q}`, { headers });
    return d.photos.map((p) => ({ source: 'pexels', type: 'image', id: `pexels-i${p.id}`, title: p.alt || query, creator: p.photographer, source_url: p.url, download_url: p.src.large2x || p.src.original, license: 'pexels', tags: query.split(' '), width: p.width, height: p.height }));
  },

  // No key needed. Only CC0/PDM/BY/BY-SA results requested (commercial + modification allowed).
  async openverse({ query, type = 'image', limit = 10 }, { f = fetch } = {}) {
    const kind = type === 'audio' ? 'audio' : 'images';
    const q = new URLSearchParams({ q: query, license_type: 'commercial,modification', page_size: String(limit) });
    const d = await json(f, `https://api.openverse.org/v1/${kind}/?${q}`);
    return d.results.map((r) => ({
      source: 'openverse', type: kind === 'audio' ? 'audio' : 'image', id: `openverse-${r.id}`, title: r.title || query, creator: r.creator || 'unknown',
      source_url: r.foreign_landing_url, download_url: r.url, license: r.license, license_url: r.license_url, attribution: r.attribution,
      tags: (r.tags ?? []).map((t) => t.name), width: r.width, height: r.height, duration: r.duration ? r.duration / 1000 : undefined,
    }));
  },

  // 3D models, HDRI skies and textures, all CC0. No key. download_files = [{url, path}] (gltf + bin + textures).
  async polyhaven({ query, type = 'model3d', limit = 10 }, { f = fetch } = {}) {
    const t = { hdri: 'hdris', texture: 'textures' }[type] ?? 'models';
    const all = await json(f, `https://api.polyhaven.com/assets?t=${t}`);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = Object.entries(all).filter(([id, a]) => words.every((w) => [id, a.name, ...(a.categories ?? []), ...(a.tags ?? [])].join(' ').toLowerCase().includes(w))).slice(0, limit);
    const out = [];
    for (const [id, a] of hit) {
      const files = await json(f, `https://api.polyhaven.com/files/${id}`);
      const base = { source: 'polyhaven', id: `polyhaven-${id}`, title: a.name, creator: (Object.keys(a.authors ?? {})[0]) || 'Poly Haven', source_url: `https://polyhaven.com/a/${id}`, license: 'cc0', tags: [...(a.categories ?? []), ...(a.tags ?? [])] };
      if (t === 'hdris') { const h = files.hdri?.['2k']?.hdr ?? files.hdri?.['1k']?.hdr; if (h) out.push({ ...base, type: 'hdri', download_url: h.url }); continue; }
      if (t === 'textures') {
        const pick = (k) => files[k]?.['2k']?.jpg ?? files[k]?.['1k']?.jpg, maps = [['Diffuse', 'color'], ['nor_gl', 'normal'], ['Rough', 'roughness'], ['Displacement', 'height']].map(([k, n]) => [pick(k), n]).filter(([m]) => m);
        if (maps.length && maps[0][1] === 'color') out.push({ ...base, type: 'texture', download_files: maps.map(([m, n]) => ({ url: m.url, path: `${n}.jpg` })) }); continue;
      }
      const g = files.gltf?.['1k']?.gltf; if (!g) continue;
      out.push({
        source: 'polyhaven', type: 'model3d', id: `polyhaven-${id}`, title: a.name, creator: (Object.keys(a.authors ?? {})[0]) || 'Poly Haven', source_url: `https://polyhaven.com/a/${id}`,
        license: 'cc0', tags: [...(a.categories ?? []), ...(a.tags ?? [])],
        download_files: [{ url: g.url, path: `${id}.gltf` }, ...Object.entries(g.include ?? {}).map(([p, v]) => ({ url: v.url, path: p }))],
      });
    }
    return out;
  },

  // Sounds: CC0 and CC-BY only; downloads the HQ mp3 preview (originals need OAuth).
  async freesound({ query, limit = 10 }, { f = fetch, env = process.env } = {}) {
    const q = new URLSearchParams({ query, token: need(env, 'FREESOUND_API_KEY'), page_size: String(limit), fields: 'id,name,url,previews,license,username,duration,tags',
      filter: 'license:("Creative Commons 0" OR "Attribution")' });
    const d = await json(f, `https://freesound.org/apiv2/search/text/?${q}`);
    return d.results.map((r) => ({
      source: 'freesound', type: 'audio', id: `freesound-${r.id}`, title: r.name, creator: r.username, source_url: r.url, download_url: r.previews['preview-hq-mp3'],
      license: /zero|\/0\//i.test(r.license) ? 'cc0' : 'by', license_url: r.license, tags: r.tags, duration: r.duration,
      attribution: `"${r.name}" by ${r.username} (freesound.org) — ${r.license}`,
    }));
  },

  // Free downloadable 3D models. Only CC0 and CC BY are asked for; the licence of every result is checked again by the library.
  async sketchfab({ query, limit = 10 }, { f = fetch, env = process.env } = {}) {
    const headers = { Authorization: `Token ${need(env, 'SKETCHFAB_API_KEY')}` };
    const q = new URLSearchParams({ type: 'models', q: query, downloadable: 'true', sort_by: '-likeCount', count: '24' });
    const { classifyLicense } = await import('./library.mjs');
    const d = await json(f, `https://api.sketchfab.com/v3/search?${q}`, { headers });
    return d.results.filter((m) => m.license && ['none', 'attribution'].includes(classifyLicense(m.license.label).risk)).slice(0, limit).map((m) => ({
      source: 'sketchfab', type: 'model3d', id: `sketchfab-${m.uid}`, title: m.name, creator: m.user?.displayName || m.user?.username || 'unknown', source_url: m.viewerUrl,
      license: classifyLicense(m.license.label).risk === 'none' ? 'cc0' : 'by', tags: (m.tags ?? []).map((t) => t.name ?? t.slug), faces: m.faceCount, animations: m.animationCount,
      attribution: `"${m.name}" by ${m.user?.displayName || m.user?.username} (${m.license.label}) ${m.viewerUrl}`,
      resolve_download: async () => { const x = await json(f, `https://api.sketchfab.com/v3/models/${m.uid}/download`, { headers }); if (!x.glb?.url) throw new Error(`sketchfab ${m.uid}: no GLB download offered`); return x.glb.url; },
    }));
  },

  // Keyless CC0/CC-BY catalogs (Venoxal-3d-library + GitHub raw fallback)
  async kenney(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.kenney(q, o); },
  async toxsam(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.toxsam(q, o); },
  async mint3d(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.mint3d(q, o); },
  async freesfx(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.freesfx(q, o); },
  async uisfx(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.uisfx(q, o); },
  async cc0music(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.cc0music(q, o); },
  async venoxal3d(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.venoxal3d(q, o); },
  async quaternius(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.quaternius(q, o); },
  async nasa3d(q, o) { return (await import('./venoxalSources.mjs')).venoxalSources.nasa3d(q, o); },
};
