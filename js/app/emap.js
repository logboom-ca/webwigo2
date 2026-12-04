/**
 * Copyright (C) 2019 Nicolas Bertin
 * Modifications Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * Modified by Michael Sweet:
 * - Added Click-to-Move (teleport) map control and collapsible Zones Quick-Jump drawer
 * - Added persistent map view state, base-layer tracking, and defensive zone layer guards
 * - Fixed cartridge start location zoom/center control and origin tracking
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

define([
  "leaflet",
  "awesomemarkers",
  "custombutton",
  "lib/m_map",
  "app/app0"
], function(leaflet, AwesomeMarkers, custombutton, mMAP, App) {

  var MAP_VIEW_STORAGE_KEY = "webwigo.mapView"
  var DEFAULT_MAP_VIEW = {
    lat : 48.8567,
    lng :  2.3508,
    zoom: 16
  }

  var map               = undefined
  var player            = undefined
  var origin            = undefined
  var zones             = []
  var clickToMoveActive = false
  var clickToMoveBtn    = undefined
  var zoneDrawer        = undefined

  function _loadMapView() {
    try {
      var raw = window.localStorage.getItem(MAP_VIEW_STORAGE_KEY)
      if (raw) {
        var parsed = JSON.parse(raw)
        if (
          parsed &&
          typeof parsed.lat === "number" && isFinite(parsed.lat) &&
          typeof parsed.lng === "number" && isFinite(parsed.lng) &&
          typeof parsed.zoom === "number" && isFinite(parsed.zoom)
        ) {
          return {
            lat : Math.max(-84, Math.min(84, parsed.lat)),
            lng : Math.max(-180, Math.min(180, parsed.lng)),
            zoom: Math.max(3, Math.min(18, Math.round(parsed.zoom)))
          }
        }
      }
    } catch (e) {
      // Ignore storage/parse failures and fall back to default Paris view
    }
    return {
      lat : DEFAULT_MAP_VIEW.lat,
      lng : DEFAULT_MAP_VIEW.lng,
      zoom: DEFAULT_MAP_VIEW.zoom
    }
  }

  function _saveMapView() {
    if (!map)
      return
    try {
      var center = map.getCenter()
      window.localStorage.setItem(MAP_VIEW_STORAGE_KEY, JSON.stringify({
        lat : center.lat,
        lng : center.lng,
        zoom: map.getZoom()
      }))
    } catch (e) {
      // Ignore storage quota or private-browsing errors
    }
  }

  function _mapOnPlayerMoveEnd(event) {
    player.setLatLng(
      mMAP.setPlayerLocation(event.target.getLatLng())
    )
  }

  function _mapOnPlayerMove(event) {
    player.setLatLng(
      mMAP.setPlayerLocation(event.target.getLatLng())
    )
  }

  function _mapPanTo(location) {
    map.panTo(location)
  }

  function _setClickToMove(enabled) {
    clickToMoveActive = !!enabled
    if (clickToMoveBtn && typeof clickToMoveBtn.setActive === "function")
      clickToMoveBtn.setActive(clickToMoveActive)
    if (map && typeof map.getContainer === "function") {
      var container = map.getContainer()
      if (container) {
        if (clickToMoveActive)
          L.DomUtil.addClass(container, "webwigo-click-to-move-active")
        else
          L.DomUtil.removeClass(container, "webwigo-click-to-move-active")
      }
    }
  }

  function _formatDistanceMeters(playerLoc, targetLoc) {
    if (!playerLoc || !targetLoc)
      return "—"
    try {
      var meters = L.latLng(playerLoc.lat, playerLoc.lng).distanceTo(
        L.latLng(targetLoc.lat, targetLoc.lng)
      )
      if (!isFinite(meters))
        return "—"
      var rounded = Math.round(meters)
      return rounded.toLocaleString() + " m"
    } catch (e) {
      return "—"
    }
  }

  function _jumpToZone(zone) {
    if (!map || !player || !zone || !zone.center)
      return

    var clamped = mMAP.setPlayerLocation({
      lat: zone.center.lat,
      lng: zone.center.lng
    })
    player.setLatLng(clamped)

    if (Array.isArray(zone.points) && zone.points.length >= 2) {
      try {
        var bounds = L.latLngBounds(zone.points)
        bounds.extend(clamped)
        if (bounds.isValid()) {
          map.fitBounds(bounds, {
            padding: [48, 48],
            maxZoom: 17,
            animate: true
          })
          return
        }
      } catch (e) {
        // Fall back to setView below
      }
    }
    map.setView(clamped, Math.max(map.getZoom(), 16), { animate: true })
  }

  function _createZoneDrawerControl() {
    var ZoneDrawerControl = L.Control.extend({
      options: {
        position: "topright"
      },

      onAdd: function() {
        var self = this
        this._isOpen = false
        this._zones = []

        var container = L.DomUtil.create("div", "webwigo-zones-control leaflet-control")
        this._container = container

        var toggleBtn = L.DomUtil.create("button", "webwigo-zones-toggle", container)
        toggleBtn.type = "button"
        toggleBtn.title = "Show/hide cartridge zones quick-jump list"
        toggleBtn.setAttribute("aria-expanded", "false")
        this._toggleBtn = toggleBtn

        var flagIcon = L.DomUtil.create("i", "fa fa-flag", toggleBtn)
        flagIcon.setAttribute("aria-hidden", "true")

        var labelSpan = L.DomUtil.create("span", "webwigo-zones-toggle-label", toggleBtn)
        labelSpan.textContent = "Zones"

        var countSpan = L.DomUtil.create("span", "webwigo-zones-count", toggleBtn)
        countSpan.textContent = "0"
        this._countEl = countSpan

        var panel = L.DomUtil.create("div", "webwigo-zones-panel", container)
        this._panel = panel

        var header = L.DomUtil.create("div", "webwigo-zones-header", panel)
        var title = L.DomUtil.create("span", "webwigo-zones-title", header)
        title.textContent = "Cartridge Zones"

        var closeBtn = L.DomUtil.create("button", "webwigo-zones-close", header)
        closeBtn.type = "button"
        closeBtn.title = "Close zones list"
        closeBtn.setAttribute("aria-label", "Close zones list")
        closeBtn.textContent = "\u00d7"

        var listEl = L.DomUtil.create("div", "webwigo-zones-list", panel)
        this._listEl = listEl

        L.DomEvent.disableClickPropagation(container)
        L.DomEvent.disableScrollPropagation(container)

        L.DomEvent.on(toggleBtn, "click", function(e) {
          L.DomEvent.stopPropagation(e)
          L.DomEvent.preventDefault(e)
          self.setOpen(!self._isOpen)
        })

        L.DomEvent.on(closeBtn, "click", function(e) {
          L.DomEvent.stopPropagation(e)
          L.DomEvent.preventDefault(e)
          self.setOpen(false)
        })

        this.render()
        return container
      },

      setOpen: function(open) {
        this._isOpen = !!open
        if (!this._container)
          return
        if (this._isOpen) {
          L.DomUtil.addClass(this._container, "is-open")
          if (this._toggleBtn)
            this._toggleBtn.setAttribute("aria-expanded", "true")
          this.render()
        } else {
          L.DomUtil.removeClass(this._container, "is-open")
          if (this._toggleBtn)
            this._toggleBtn.setAttribute("aria-expanded", "false")
        }
      },

      updateZones: function(zoneList) {
        this._zones = Array.isArray(zoneList) ? zoneList : []
        if (this._countEl)
          this._countEl.textContent = String(this._zones.length)
        if (this._isOpen || this._zones.length === 0)
          this.render()
      },

      refreshDistances: function() {
        if (!this._isOpen || !this._zones || this._zones.length === 0)
          return
        var playerLoc = player ? player.getLatLng() : mMAP.getPlayerLocation()
        var distNodes = this._listEl ? this._listEl.querySelectorAll("[data-zone-idx]") : []
        if (!distNodes || distNodes.length !== this._zones.length) {
          this.render()
          return
        }
        for (var i = 0; i < this._zones.length; i++) {
          var z = this._zones[i]
          var el = distNodes[i]
          if (el && z)
            el.textContent = _formatDistanceMeters(playerLoc, z.center)
        }
      },

      render: function() {
        if (!this._listEl)
          return

        while (this._listEl.firstChild)
          this._listEl.removeChild(this._listEl.firstChild)

        if (!this._zones || this._zones.length === 0) {
          var empty = document.createElement("div")
          empty.className = "webwigo-zones-empty"
          empty.textContent = "No zones loaded. Load and start a cartridge to list and jump to zones."
          this._listEl.appendChild(empty)
          return
        }

        var playerLoc = player ? player.getLatLng() : mMAP.getPlayerLocation()

        for (var i = 0; i < this._zones.length; i++) {
          (function(zone, listEl) {
            var row = document.createElement("div")
            row.className = "webwigo-zone-item" + (zone.active ? "" : " is-inactive")

            var info = document.createElement("div")
            info.className = "webwigo-zone-info"

            var nameEl = document.createElement("div")
            nameEl.className = "webwigo-zone-name"
            nameEl.textContent = zone.name || ("Zone #" + zone.idx)
            nameEl.title = nameEl.textContent
            info.appendChild(nameEl)

            var meta = document.createElement("div")
            meta.className = "webwigo-zone-meta"

            var badge = document.createElement("span")
            if (zone.active && zone.visible) {
              badge.className = "webwigo-zone-badge is-active"
              badge.textContent = "Active"
            } else if (zone.active) {
              badge.className = "webwigo-zone-badge is-hidden"
              badge.textContent = "Hidden"
            } else {
              badge.className = "webwigo-zone-badge is-inactive"
              badge.textContent = "Inactive"
            }
            meta.appendChild(badge)

            var dist = document.createElement("span")
            dist.className = "webwigo-zone-dist"
            dist.setAttribute("data-zone-idx", String(zone.idx))
            dist.textContent = _formatDistanceMeters(playerLoc, zone.center)
            meta.appendChild(dist)

            info.appendChild(meta)
            row.appendChild(info)

            var jumpBtn = document.createElement("button")
            jumpBtn.type = "button"
            jumpBtn.className = "webwigo-zone-jump-btn"
            jumpBtn.textContent = "Jump"
            if (!zone.center) {
              jumpBtn.disabled = true
              jumpBtn.title = "Zone has no coordinates"
            } else {
              jumpBtn.title = "Move player to " + (zone.name || ("Zone #" + zone.idx))
              L.DomEvent.on(jumpBtn, "click", function(e) {
                L.DomEvent.stopPropagation(e)
                L.DomEvent.preventDefault(e)
                _jumpToZone(zone)
              })
            }
            row.appendChild(jumpBtn)

            listEl.appendChild(row)
          })(this._zones[i], this._listEl)
        }
      }
    })

    return new ZoneDrawerControl()
  }

  function _mapCreate(div, loc, zoom) {
    map = L.map(div, {
      minZoom     : 3,
      maxZoom     : 18,
      preferCanvas: true
    })
    map.setView(loc, typeof zoom === "number" ? zoom : DEFAULT_MAP_VIEW.zoom)
    map.setMaxBounds([[-85, -190], [+85, +190]])

    // layers setup (HTTPS-native, no API keys required)
    var osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: 'Map data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 18
    })

    var openTopo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: 'Map data: &copy; OpenStreetMap contributors, SRTM | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
      maxNativeZoom: 17,
      maxZoom: 18
    })

    var esriSat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
      maxZoom: 18
    })

    var esriHybrid = L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
        maxZoom: 18,
        zIndex: 1
      }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Labels &copy; Esri',
        maxZoom: 18,
        zIndex: 2
      })
    ])

    var esriStreet = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, Intermap, iPC, NRCAN, Esri Japan, METI, Esri China (Hong Kong), Esri (Thailand), TomTom',
      maxZoom: 18
    })

    var layers = {
      "&nbsp;OpenStreetMap" : osm,
      "&nbsp;OpenTopoMap"   : openTopo,
      "&nbsp;Esri Satellite": esriSat,
      "&nbsp;Esri Hybrid"   : esriHybrid,
      "&nbsp;Esri Street"   : esriStreet
    }

    // select default layer
    map.addLayer(osm)
    if (typeof mMAP.setActiveBaseLayer === "function")
      mMAP.setActiveBaseLayer("OpenStreetMap")

    map.on("baselayerchange", function(e) {
      if (e && e.name && typeof mMAP.setActiveBaseLayer === "function") {
        var cleanName = String(e.name).replace(/&nbsp;/gi, " ").replace(/<[^>]*>/g, "").trim()
        mMAP.setActiveBaseLayer(cleanName || "Unknown")
      }
    })

    // map controls
    L.control.layers(layers, {}, {
      position: "topleft"
    }).addTo(map)

    L.control.custombutton({
      title   : "Zoom and center map to player location",
      icon    : "fa fa-user fa-lg",
      callback: function() {
        map.setView(player.getLatLng(), 16)
      }
    }).addTo(map)

    L.control.custombutton({
      title   : "Zoom and center map to cartridge start location",
      icon    : "fa fa-circle-o fa-lg",
      callback: function() {
        var target = (typeof mMAP.getOrigin === "function" && mMAP.getOrigin()) || origin
        if (target && typeof target.lat === "number" && typeof target.lng === "number" && isFinite(target.lat) && isFinite(target.lng))
          map.setView([target.lat, target.lng], 16, { animate: true })
      }
    }).addTo(map)

    L.control.custombutton({
      title   : "Move player to cartridge start location",
      icon    : "fa fa-dot-circle-o fa-lg",
      callback: function() {
        var target = (typeof mMAP.getOrigin === "function" && mMAP.getOrigin()) || origin
        if (!target || typeof target.lat !== "number" || typeof target.lng !== "number" || !isFinite(target.lat) || !isFinite(target.lng))
          return
        var clamped = mMAP.setPlayerLocation({ lat: target.lat, lng: target.lng })
        player.setLatLng(clamped)
        map.setView([clamped.lat, clamped.lng], 16, { animate: true })
      }
    }).addTo(map)

    L.control.custombutton({
      title   : "Move player to my current GPS location",
      icon    : "fa fa-crosshairs fa-lg",
      callback: function() {
        if (!navigator || !navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== "function") {
          console.warn("Geolocation is not supported by this browser.")
          return
        }
        try {
          navigator.geolocation.getCurrentPosition(
            function(position) {
              var latlng = {
                lat: position.coords.latitude,
                lng: position.coords.longitude
              }
              var clamped = mMAP.setPlayerLocation(latlng)
              player.setLatLng(clamped)
              map.setView(clamped, 16)
            },
            function(err) {
              console.warn("Unable to retrieve current GPS location:", (err && err.message) ? err.message : err)
            },
            {
              enableHighAccuracy: true,
              timeout           : 10000,
              maximumAge        : 30000
            }
          )
        } catch (e) {
          console.warn("Unable to retrieve current GPS location:", (e && e.message) ? e.message : e)
        }
      }
    }).addTo(map)

    // Developer tool: toggleable Click-to-Move (Teleport Mode)
    clickToMoveBtn = L.control.custombutton({
      title      : "Enable Click-to-Move (click map to teleport player)",
      activeTitle: "Click-to-Move enabled (click map to teleport player; click button to disable)",
      icon       : "fa fa-map-pin fa-lg",
      className  : "webwigo-click-to-move-control",
      callback   : function() {
        _setClickToMove(!clickToMoveActive)
      }
    }).addTo(map)

    // Developer tool: Zone Quick-Jump drawer
    zoneDrawer = _createZoneDrawerControl().addTo(map)

    L.control.scale({
      position: "bottomleft",
      maxWidth: 200
    }).addTo(map)

    // player
    player = L.marker(loc, {
      title       : "Player",
      draggable   : true,
      zIndexOffset: 1000,
      icon        : L.AwesomeMarkers.icon({
        icon       : "user" ,
        prefix     : "fa"   ,
        markerColor: "green"
      })
    })
    player.on("dragend", _mapOnPlayerMoveEnd)
    player.on("drag"   , _.throttle(_mapOnPlayerMove, 500))
    player.addTo(map)

    // Click-to-Move map click handler (only acts when Click-to-Move is enabled)
    map.on("click", function(e) {
      if (!clickToMoveActive || !e || !e.latlng || !player)
        return
      var clamped = mMAP.setPlayerLocation({
        lat: e.latlng.lat,
        lng: e.latlng.lng
      })
      player.setLatLng(clamped)
    })

    // Allow Escape key to cleanly exit Click-to-Move mode
    $(document).on("keydown.webwigoClickToMove", function(e) {
      if (clickToMoveActive && e && (e.key === "Escape" || e.keyCode === 27))
        _setClickToMove(false)
    })

    // persist map pan/zoom changes
    map.on("moveend", _saveMapView)
    map.on("zoomend", _saveMapView)
  }

  var ViewEMap = Backbone.View.extend({
    initialize: function() {
      var savedView = _loadMapView()
      origin = {
        lat: savedView.lat,
        lng: savedView.lng
      }

      _mapCreate($("#id-emap")[0], origin, savedView.zoom)

      mMAP.Create()
      mMAP.Start (origin)
      if (zoneDrawer)
        zoneDrawer.updateZones(mMAP.getZones())

      // fullpage plugin event: redraw map when section1 (= map) is loaded
      this.listenTo(App, "evt-app-on-section-loaded", function(anchor, index) {
        if (index == 1)
          map.invalidateSize()
      })

      // fullpage plugin event: redraw map when window is resized
      this.listenTo(App, "evt-app-on-window-resize", function() {
        map.invalidateSize()
      })

      // mMAP.Setup(location) event
      this.listenTo(mMAP, "evt-map-start", function(loc) {
        if (!loc || typeof loc.lat !== "number" || typeof loc.lng !== "number")
          return
        origin = { lat: loc.lat, lng: loc.lng }
        player.setLatLng(origin)
        _mapPanTo(origin)
      })

      // Update cartridge start origin without moving the player
      this.listenTo(mMAP, "evt-map-origin", function(loc) {
        if (!loc || typeof loc.lat !== "number" || typeof loc.lng !== "number")
          return
        origin = { lat: loc.lat, lng: loc.lng }
      })

      // Update zone distances whenever player moves
      this.listenTo(mMAP, "evt-map-set-player-location", _.throttle(function() {
        if (zoneDrawer)
          zoneDrawer.refreshDistances()
      }, 200))

      // Update Zone Quick-Jump list whenever zones change or reset
      this.listenTo(mMAP, "evt-map-zones-updated", function(zoneList) {
        if (zoneDrawer)
          zoneDrawer.updateZones(zoneList)
      })

      // mMAP.Reset() event
      this.listenTo(mMAP, "evt-map-reset", function() {
        if (!map)
          return
        for(var i = 0 ; i < zones.length ; i++) {
          var zone = zones[i]
          if (zone && map.hasLayer(zone))
            map.removeLayer(zone)
          zones[i] = null
        }
      })

      // mMAP.RefreshZone(zone) event (insert a zone)
      this.listenTo(mMAP, "evt-map-insert-zone", function(zone) {
        if (!map || !zone || zone.idx === undefined || zone.idx === null)
          return
        var id = zone.idx

        if (!zones[id])
          zones[id] = L.polygon([], { weight: 3 })

        if (zone.visible)
          zones[id].setStyle({ color: "green" })
        else
          zones[id].setStyle({ color: "red" })

        zones[id].setLatLngs(Array.isArray(zone.points) ? zone.points : [])
        zones[id].bindPopup ((zone.name || "")+" ("+(zone.visible ? "visible" : "not visible")+")")

        if (zones[id] && !map.hasLayer(zones[id]))
          zones[id].addTo(map)
        if (zones[id] && map.hasLayer(zones[id]))
          zones[id].redraw()
      })

      // mMAP.RefreshZone(zone) event (remove a zone)
      this.listenTo(mMAP, "evt-map-remove-zone", function(zone) {
        if (!map || !zone || zone.idx === undefined || zone.idx === null)
          return
        var id = zone.idx
        if (zones[id] && map.hasLayer(zones[id]))
          map.removeLayer(zones[id])
      })
    },
  })

  // singleton
  var _instance;
  return function getViewEMap() {
    return (_instance = (_instance || new ViewEMap()))
  }
});
