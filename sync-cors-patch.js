/* ============================================================================
 * todo2027 sync 함수 — CORS 패치 (GitHub Pages → Netlify Function 교차 출처 호출용)
 * 대상: https://todo2027.netlify.app/.netlify/functions/sync
 * 작성일: 2027-01-01
 *
 * [프론트엔드가 실제로 보내는 요청 — todo2027 index.html에서 확인한 그대로]
 *   1) 조회  GET  https://todo2027.netlify.app/.netlify/functions/sync?room=minseung-boyoung
 *            headers: { Accept: 'application/json' }, cache: 'no-store'
 *            → 단순 요청(simple request)이라 preflight 없음. 응답에 ACAO만 있으면 됨.
 *   2) 저장  POST https://todo2027.netlify.app/.netlify/functions/sync?room=minseung-boyoung
 *            headers: { Content-Type: 'application/json' }
 *            body:    { updatedAt, actor, payload: state }
 *            → Content-Type: application/json 이라 preflight(OPTIONS) 발생.
 *              Access-Control-Request-Method: POST
 *              Access-Control-Request-Headers: content-type
 *   3) 20초 폴링은 1)의 GET을 반복. 그 외 메서드(PUT/DELETE)는 쓰지 않음.
 *
 * [현재 서버 상태 — 2027-01-01 실측]
 *   OPTIONS → 405 Method Not Allowed (Allow-* 헤더 없음)
 *   GET     → 200, Access-Control-Allow-Origin 없음
 *   ⇒ 지금 그대로면 GitHub Pages에서 부른 요청은 브라우저가 차단함.
 *
 * [적용 방법 — 둘 중 하나]
 *   A. (권장, 가장 간단) Netlify 프로젝트의 netlify/functions/sync.mjs 내용을
 *      이 파일의 아래 "본문" 전체로 교체 → Netlify에 재배포(Deploys → Trigger deploy).
 *      index.html 안에 들어 있는 NETLIFY_FN_TEMPLATE와 현재 서버 응답(GET/POST/405)이
 *      정확히 일치해서, 원본도 이 코드와 같은 v2 형식일 가능성이 높음.
 *   B. 원본 sync.mjs / sync.js를 그대로 두고 합치고 싶다면, 원본 파일을 올려 주시면
 *      아래 "최소 패치 조각"을 원본에 맞춰 합쳐 드림.
 *      (최소 패치 조각: corsHeaders() + OPTIONS 분기 + 기존 Response 헤더에 ...corsHeaders(req) 추가)
 *
 *   ※ 파일 확장자: Netlify 함수 폴더에서는 배포 파일명을 원본과 같게(sync.mjs 또는 sync.js) 유지.
 *     이 파일(sync-cors-patch.js)은 작업용 사본이며, Netlify에 올릴 파일은 내용만 옮겨 담으면 됨.
 * ============================================================================ */

/* 허용 출처: GitHub Pages는 경로와 무관하게 origin이 'https://xvoi.github.io' 하나임.
 * (https://xvoi.github.io/<저장소명>/ 어디에 올려도 origin은 https://xvoi.github.io)
 * 기존 Netlify 페이지는 같은 출처(same-origin)라 CORS가 필요 없지만, 혹시 몰라 목록에 남겨 둠. */
const ALLOWED_ORIGINS = [
  'https://xvoi.github.io',
  'https://todo2027.netlify.app',
];

/* Origin이 허용 목록에 있으면 그대로 echo, 없으면(서버 간 호출·curl) 기본값 github.io.
 * 허용 목록 밖의 브라우저 출처에는 ACAO를 붙이지 않아 브라우저가 차단하게 함. */
function resolveAllowOrigin(req) {
  const origin = (req.headers.get('origin') || '').trim();
  if (!origin) return 'https://xvoi.github.io';
  if (ALLOWED_ORIGINS.indexOf(origin) !== -1) return origin;
  // 로컬 정적 서버로 미리 테스트하고 싶으면 아래 한 줄을 켜 둠 (localhost·127.0.0.1 아무 포트)
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function corsHeaders(req) {
  const allowOrigin = resolveAllowOrigin(req);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (allowOrigin) h['Access-Control-Allow-Origin'] = allowOrigin;
  return h;
}

function jsonResponse(data, status, req) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign(
      { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      corsHeaders(req)
    ),
  });
}

/* ----------------------------------------------------------------------------
 * 본문 — Netlify Functions v2 형식 (원본 템플릿과 같은 구조)
 * -------------------------------------------------------------------------- */
import { getStore } from '@netlify/blobs';

export default async (req) => {
  // 1) CORS preflight: POST + Content-Type: application/json 앞에 브라우저가 먼저 보내는 OPTIONS
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }

  try {
    const url = new URL(req.url);
    const room = (url.searchParams.get('room') || 'minseung-boyoung').replace(/[^a-zA-Z0-9_-]/g, '');
    const store = getStore('wedding-dashboard');

    if (req.method === 'GET') {
      const data = await store.get(room, { type: 'json' });
      return jsonResponse(data || { empty: true }, 200, req);
    }

    if (req.method === 'POST') {
      const body = await req.json();
      await store.setJSON(room, body);
      return jsonResponse({ ok: true, updatedAt: body.updatedAt || Date.now() }, 200, req);
    }

    return new Response('Method Not Allowed', { status: 405, headers: corsHeaders(req) });
  } catch (err) {
    return jsonResponse({ ok: false, error: String((err && err.message) || err) }, 500, req);
  }
};

/* ============================================================================
 * [참고 A] 원본이 Netlify Functions v1(exports.handler = async (event) => ...) 형식일 때
 *           원본에 아래 3가지만 끼워 넣으면 됨. (아래는 설명용 주석 — 실행 코드 아님)
 *
 *   const ALLOWED_ORIGINS = ['https://xvoi.github.io', 'https://todo2027.netlify.app'];
 *   function corsHeaders(event) {
 *     const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || '';
 *     const allow = !origin ? 'https://xvoi.github.io'
 *                 : (ALLOWED_ORIGINS.indexOf(origin) !== -1 ? origin : null);
 *     const h = {
 *       'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
 *       'Access-Control-Allow-Headers': 'Content-Type, Accept',
 *       'Access-Control-Max-Age': '86400',
 *       'Vary': 'Origin',
 *     };
 *     if (allow) h['Access-Control-Allow-Origin'] = allow;
 *     return h;
 *   }
 *
 *   exports.handler = async (event) => {
 *     const cors = corsHeaders(event);
 *     if (event.httpMethod === 'OPTIONS') {
 *       return { statusCode: 204, headers: cors, body: '' };
 *     }
 *     // ... 기존 GET/POST 처리 ...
 *     // 기존 return 마다 headers 에 ...cors 를 합쳐 줌:
 *     //   return { statusCode: 200, headers: { 'Content-Type': 'application/json', ...cors }, body: JSON.stringify(...) };
 *   };
 *
 * [참고 B] 배포 후 확인 명령 (읽기 전용, 데이터 변경 없음)
 *   curl -i -X OPTIONS "https://todo2027.netlify.app/.netlify/functions/sync?room=minseung-boyoung" \
 *     -H "Origin: https://xvoi.github.io" \
 *     -H "Access-Control-Request-Method: POST" \
 *     -H "Access-Control-Request-Headers: content-type"
 *   → HTTP/2 204 + access-control-allow-origin: https://xvoi.github.io
 *               + access-control-allow-methods: GET, POST, OPTIONS
 *               + access-control-allow-headers: Content-Type, Accept
 *
 *   curl -i "https://todo2027.netlify.app/.netlify/functions/sync?room=minseung-boyoung" \
 *     -H "Origin: https://xvoi.github.io" -H "Accept: application/json"
 *   → HTTP/2 200 + access-control-allow-origin: https://xvoi.github.io
 *
 * [참고 C] GitHub Pages의 index.html 쪽 호출 주소
 *   rename: /.netlify/functions/sync  →  https://todo2027.netlify.app/.netlify/functions/sync
 *   (index.html 안에 이미 반영되어 있음 — 상대 경로로 남은 곳 없음)
 * ============================================================================ */
