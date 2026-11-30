/*
    Copyright (C) 2019 Nicolas Bertin

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.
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

  var map    = undefined
  var player = undefined
  var origin = undefined
  var zones  = []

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
        map.setView(origin, 16)
      }
    }).addTo(map)

    L.control.custombutton({
      title   : "Move player to cartridge start location",
      icon    : "fa fa-dot-circle-o fa-lg",
      callback: function() {
        player.setLatLng(
          mMAP.setPlayerLocation(origin)
        )
        map.setView(origin, 16)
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
        player.setLatLng(loc)
        _mapPanTo(loc)
        origin = loc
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
