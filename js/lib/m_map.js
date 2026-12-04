/**
 * Copyright (C) 2019 Nicolas Bertin
 * Modifications Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * Modified by Michael Sweet:
 * - Added zone registry, polygon centroid calculation, and evt-map-zones-updated events for Zone Quick-Jump and Inspector
 * - Added origin tracking (setOrigin/getOrigin), active base-layer tracking, and coordinate clamping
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
  "lib/m_rdr"
], function(mRDR) {

  var _this            = {}
  var _zones           = {}
  var _playerLocation  = null
  var _origin          = null
  var _activeBaseLayer = "OpenStreetMap"

  function _normalizePoints(rawPoints) {
    var list = []
    if (!rawPoints)
      return list

    var items = Array.isArray(rawPoints) ? rawPoints : _.values(rawPoints)
    for (var i = 0; i < items.length; i++) {
      var pt = items[i]
      if (
        pt &&
        typeof pt.lat === "number" && isFinite(pt.lat) &&
        typeof pt.lng === "number" && isFinite(pt.lng)
      ) {
        list.push({ lat: pt.lat, lng: pt.lng })
      }
    }
    return list
  }

  function _isPointInPolygon(pt, polygon) {
    if (!polygon || polygon.length < 3)
      return false
    var inside = false
    for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      var xi = polygon[i].lng, yi = polygon[i].lat
      var xj = polygon[j].lng, yj = polygon[j].lat
      var intersect = ((yi > pt.lat) !== (yj > pt.lat)) &&
        (pt.lng < ((xj - xi) * (pt.lat - yi)) / ((yj - yi) || 1e-12) + xi)
      if (intersect)
        inside = !inside
    }
    return inside
  }

  function _computeZoneCenter(points) {
    if (!points || points.length === 0)
      return null
    if (points.length === 1)
      return { lat: points[0].lat, lng: points[0].lng }

    // Exclude duplicate closing vertex if last equals first
    var n = points.length
    if (
      n > 2 &&
      points[0].lat === points[n - 1].lat &&
      points[0].lng === points[n - 1].lng
    ) {
      n -= 1
    }

    var sumLat = 0, sumLng = 0
    var minLat =  Infinity, maxLat = -Infinity
    var minLng =  Infinity, maxLng = -Infinity
    for (var i = 0; i < n; i++) {
      var p = points[i]
      sumLat += p.lat
      sumLng += p.lng
      if (p.lat < minLat) minLat = p.lat
      if (p.lat > maxLat) maxLat = p.lat
      if (p.lng < minLng) minLng = p.lng
      if (p.lng > maxLng) maxLng = p.lng
    }

    var mean = { lat: sumLat / n, lng: sumLng / n }
    if (n < 3 || _isPointInPolygon(mean, points))
      return mean

    var bboxCenter = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 }
    if (_isPointInPolygon(bboxCenter, points))
      return bboxCenter

    return { lat: points[0].lat, lng: points[0].lng }
  }

  function _cloneZoneRecord(rec) {
    return {
      idx    : rec.idx,
      name   : rec.name,
      active : rec.active,
      visible: rec.visible,
      points : rec.points.slice(),
      center : rec.center ? { lat: rec.center.lat, lng: rec.center.lng } : null
    }
  }

  _this.getZones = function() {
    var keys = Object.keys(_zones)
    var list = []
    for (var i = 0; i < keys.length; i++) {
      list.push(_cloneZoneRecord(_zones[keys[i]]))
    }
    list.sort(function(a, b) {
      var rankA = a.active ? (a.visible ? 0 : 1) : 2
      var rankB = b.active ? (b.visible ? 0 : 1) : 2
      if (rankA !== rankB)
        return rankA - rankB
      var nameA = (a.name || "").toLowerCase()
      var nameB = (b.name || "").toLowerCase()
      if (nameA < nameB) return -1
      if (nameA > nameB) return 1
      return (a.idx || 0) - (b.idx || 0)
    })
    return list
  }

  _this.getZone = function(idx) {
    if (idx === undefined || idx === null || !_zones[idx])
      return null
    return _cloneZoneRecord(_zones[idx])
  }

  _this.getPlayerLocation = function() {
    if (!_playerLocation)
      return null
    return { lat: _playerLocation.lat, lng: _playerLocation.lng }
  }

  _this.getActiveBaseLayer = function() {
    return _activeBaseLayer
  }

  _this.setActiveBaseLayer = function(name) {
    if (!name || typeof name !== "string")
      return _activeBaseLayer
    var clean = name.trim()
    if (!clean)
      return _activeBaseLayer
    _activeBaseLayer = clean
    _this.trigger("evt-map-base-layer-change", _activeBaseLayer)
    return _activeBaseLayer
  }

  _this.setPlayerLocation = function(loc) {
    if (!loc || typeof loc.lat !== "number" || typeof loc.lng !== "number" || !isFinite(loc.lat) || !isFinite(loc.lng))
      return _playerLocation ? { lat: _playerLocation.lat, lng: _playerLocation.lng } : { lat: 0, lng: 0 }

    var bounds  = {
      lat:  84,
      lng: 180
    }
    var lat = loc.lat
    var lng = loc.lng
    // fix location according to bounds
    if (Math.abs(lat) > bounds.lat)
      lat = ((lat > 0) ? +1 : -1) * bounds.lat
    if (Math.abs(lng) > bounds.lng)
      lng = ((lng > 0) ? +1 : -1) * bounds.lng

    _playerLocation = { lat: lat, lng: lng }
    _this.trigger("evt-map-set-player-location", { lat: lat, lng: lng })
    return { lat: lat, lng: lng }
  }

  _this.setOrigin = function(loc) {
    if (!loc || typeof loc.lat !== "number" || typeof loc.lng !== "number" || !isFinite(loc.lat) || !isFinite(loc.lng))
      return _origin ? { lat: _origin.lat, lng: _origin.lng } : null
    var lat = Math.max(-84, Math.min(84, loc.lat))
    var lng = Math.max(-180, Math.min(180, loc.lng))
    _origin = { lat: lat, lng: lng }
    _this.trigger("evt-map-origin", { lat: lat, lng: lng })
    return { lat: lat, lng: lng }
  }

  _this.getOrigin = function() {
    if (!_origin)
      return null
    return { lat: _origin.lat, lng: _origin.lng }
  }

  //
  // Called when a zone is updated
  //
  // FIXME: should be Update()
  // FIXME: evt-map-zone-inserted
  // FIXME: evt-map-zone-removed
  _this.RefreshZone = function(zone) {
    if (!zone || zone.idx === undefined || zone.idx === null)
      return

    var pts = _normalizePoints(zone.points)
    _zones[zone.idx] = {
      idx    : zone.idx,
      name   : zone.name || ("Zone #" + zone.idx),
      active : !!zone.active,
      visible: !!zone.visible,
      points : pts,
      center : _computeZoneCenter(pts)
    }

    var reader = mRDR.getReader()
    var canSeeHidden = !!(reader && typeof reader.canSeeHiddenZones === "function" && reader.canSeeHiddenZones())
    if (zone.active) {
      if (zone.visible || canSeeHidden) {
        _this.trigger("evt-map-insert-zone", zone)
      } else {
        _this.trigger("evt-map-remove-zone", zone)
      }
    } else {
      _this.trigger("evt-map-remove-zone", zone)
    }

    _this.trigger("evt-map-zones-updated", _this.getZones())
  }

  _this.Reset = function() {
    _zones = {}
    _this.trigger("evt-map-reset")
    _this.trigger("evt-map-zones-updated", [])
  }

  _this.Start = function(loc) {
    var clamped = _this.setPlayerLocation(loc)
    _origin = { lat: clamped.lat, lng: clamped.lng }
    _this.trigger("evt-map-start", { lat: clamped.lat, lng: clamped.lng })
  }

  _this.Create = function() {
   _this.trigger("evt-map-create")
  }

  // extends module with Backbone Events
  _.extend(_this, Backbone.Events)
  return _this
});
