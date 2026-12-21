// 自托管 Meting 兼容接口（仅网易云），供 /music/ 与音乐胶囊使用。
// 接口：GET /?server=netease&type=playlist|song|url|lrc&id=<id>

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Range,Content-Type',
  'Access-Control-Expose-Headers': 'Content-Length,Content-Range',
};

const NETEASE_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  Referer: 'https://music.163.com/',
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
      ...CORS,
    },
  });

const text = (value, status = 200) =>
  new Response(value, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      ...CORS,
    },
  });

const httpsUrl = (value) => String(value || '').replace(/^http:\/\//i, 'https://');

const netease = async (path) => {
  const response = await fetch(`https://music.163.com${path}`, {
    headers: NETEASE_HEADERS,
  });
  if (!response.ok) throw new Error(`NetEase HTTP ${response.status}`);
  return response.json();
};

const mapTrack = (track, origin) => ({
  id: track.id,
  name: track.name,
  artist: (track.ar ?? track.artists ?? [])
    .map((artist) => artist?.name)
    .filter(Boolean)
    .join(' / '),
  url: `${origin}/?server=netease&type=url&id=${track.id}`,
  pic: track.al?.picUrl || track.album?.picUrl
    ? `${httpsUrl(track.al?.picUrl ?? track.album?.picUrl)}?param=300y300`
    : '',
  lrc: `${origin}/?server=netease&type=lrc&id=${track.id}`,
});

const SONG_CHUNK = 80;

const handlePlaylist = async (id, origin) => {
  const data = await netease(
    `/api/v6/playlist/detail?id=${encodeURIComponent(id)}`,
  );
  const playlist = data?.playlist;
  if (!playlist) throw new Error('歌单不存在');
  // playlist/tracks 只返回前 10 首，完整曲目要通过 trackIds 分批取详情。
  const ids = Array.isArray(playlist.trackIds)
    ? playlist.trackIds.map((item) => item?.id).filter(Boolean)
    : [];
  if (!ids.length && Array.isArray(playlist.tracks)) {
    return playlist.tracks.map((track) => mapTrack(track, origin));
  }
  const chunks = [];
  for (let index = 0; index < ids.length; index += SONG_CHUNK) {
    chunks.push(ids.slice(index, index + SONG_CHUNK));
  }
  const batches = await Promise.all(
    chunks.map((group) => {
      const c = encodeURIComponent(
        JSON.stringify(group.map((trackId) => ({ id: trackId }))),
      );
      return netease(`/api/v3/song/detail?c=${c}`).then(
        (result) => result?.songs ?? [],
      );
    }),
  );
  const songs = new Map();
  batches.flat().forEach((song) => songs.set(song.id, song));
  const tracks = ids.map((trackId) => songs.get(trackId)).filter(Boolean);
  if (!tracks.length) throw new Error('歌单为空或歌曲不可用');
  return tracks.map((track) => mapTrack(track, origin));
};

const handleSong = async (id, origin) => {
  const data = await netease(
    `/api/song/detail/?id=${encodeURIComponent(id)}&ids=[${encodeURIComponent(id)}]`,
  );
  const track = data?.songs?.[0];
  if (!track) throw new Error('歌曲不存在');
  return [mapTrack(track, origin)];
};

const handleLyric = async (id) => {
  const data = await netease(
    `/api/song/lyric?id=${encodeURIComponent(id)}&lv=1&kv=1&tv=-1`,
  );
  return data?.lrc?.lyric || '';
};

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json({ error: 'Method Not Allowed' }, 405);
    }
    const url = new URL(request.url);
    const server = String(url.searchParams.get('server') || 'netease').toLowerCase();
    const type = String(url.searchParams.get('type') || 'playlist').toLowerCase();
    const id = String(url.searchParams.get('id') || '').trim();
    if (server !== 'netease') {
      return json({ error: '仅支持 server=netease' }, 400);
    }
    if (!/^\d+$/.test(id)) {
      return json({ error: '缺少合法的 id 参数' }, 400);
    }
    const origin = url.origin;
    try {
      switch (type) {
        case 'playlist':
          return json(await handlePlaylist(id, origin));
        case 'song':
          return json(await handleSong(id, origin));
        case 'url':
          return new Response(null, {
            status: 302,
            headers: {
              Location: `https://music.163.com/song/media/outer/url?id=${id}.mp3`,
              'Cache-Control': 'public, max-age=300',
              ...CORS,
            },
          });
        case 'lrc':
          return text(await handleLyric(id));
        default:
          return json({ error: `不支持的 type：${type}` }, 400);
      }
    } catch (error) {
      return json({ error: error?.message || '请求失败' }, 502);
    }
  },
};
