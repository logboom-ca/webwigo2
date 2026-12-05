/**
 * Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/*
 * WebWigo Lightweight PWA Service Worker
 * Cache-First for vendor libs/images; Stale-While-Revalidate for app shell & Lua assets.
 */

var CACHE_PREFIX = 'webwigo-static-';
var CACHE_NAME   = CACHE_PREFIX + 'v10';

var PRECACHE_ASSETS = [
  './',
  './index.html',
  './import.css',
  './css/styles.css',
  './js/boot.js',
  './js/app/app0.js',
  './js/app/app1.js',
  './js/app/emap.js',
  './js/app/load.js',
  './js/app/L.CustomButton.js',
  './js/lib/m_gui.js',
  './js/lib/m_gui.css',
  './js/lib/m_wig.js',
  './js/lib/m_emu.js',
  './js/lib/m_lua.js',
  './js/lib/m_map.js',
  './js/lib/m_rdr.js',
  './js/lib/m_gps.js',
  './js/lib/m_scr.js',
  './js/lib/m_tpl.js',
  './js/lib/m_url.js',
  './js/lib/m_gwx.js',
  './js/lib/m_gwc.js',
  './js/lib/m_gwz.js',
  './js/lib/m_src.js',
  './lib/require.js',
  './lib/leaflet.js',
  './lib/leaflet.css',
  './lib/screenfull.min.js',
  './lua/Loader.lua',
  './lua/WIGInternal.lua',
  './lua/Wherigo.Engine.luac',
  './lua/base64.lua',
  './lua/dkjson-v2.5.lua'
];

self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return Promise.all(
        PRECACHE_ASSETS.map(function(url) {
          return cache.add(url).catch(function() {
            // Skip any individual asset failure so install still completes
          });
        })
      );
    }).then(function() {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys.map(function(key) {
          if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function() {
      return self.clients.claim();
    })
  );
});

function isCacheFirstAsset(pathname) {
  return pathname.indexOf('/lib/') === 0 || pathname.indexOf('/img/') === 0;
}

function isStaticAppAsset(pathname) {
  return (
    pathname === '/' ||
    pathname === '/index.html' ||
    pathname === '/import.css' ||
    pathname.indexOf('/css/') === 0 ||
    pathname.indexOf('/js/') === 0 ||
    pathname.indexOf('/lib/') === 0 ||
    pathname.indexOf('/lua/') === 0 ||
    pathname.indexOf('/img/') === 0
  );
}

self.addEventListener('fetch', function(event) {
  var request = event.request;
  if (request.method !== 'GET')
    return;

  var url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }

  // Only cache same-origin static app assets (leave map tiles and external URLs untouched)
  if (url.origin !== self.location.origin)
    return;

  if (!isStaticAppAsset(url.pathname))
    return;

  if (isCacheFirstAsset(url.pathname)) {
    // Cache-First for immutable vendor libraries, fonts, and icons
    event.respondWith(
      caches.open(CACHE_NAME).then(function(cache) {
        return cache.match(request).then(function(cached) {
          if (cached)
            return cached;
          return fetch(request).then(function(response) {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone());
            }
            return response;
          });
        });
      })
    );
    return;
  }

  // Network-First with cache fallback for HTML, CSS, JS, and Lua engine files
  // Ensures updates take effect immediately when online while preserving offline support
  event.respondWith(
    caches.open(CACHE_NAME).then(function(cache) {
      return fetch(request).then(function(response) {
        if (response && response.ok && response.type === 'basic') {
          cache.put(request, response.clone());
        }
        return response;
      }).catch(function() {
        return cache.match(request).then(function(cached) {
          if (cached)
            return cached;
          if (request.mode === 'navigate')
            return cache.match('./index.html');
          return Response.error();
        });
      });
    })
  );
});
