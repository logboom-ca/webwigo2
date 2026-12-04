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

define([
  "lib/m_map",
  "lib/m_gps",
  "lib/m_rdr",
  "lib/m_emu",
  "lib/m_wig",
  "app/app0"
], function(mMAP, mGPS, mRDR, mEMU, mWIG, App) {

  var MAX_LOG_ENTRIES = 200

  var _logs           = []
  var _logSeq         = 0
  var _activeFilter   = "all" // "all" | "zones" | "errors"
  var _isOpen         = false
  var _emuState       = "idle" // "idle" | "loaded" | "playing" | "stopped"
  var _runtimeObjects = {
    zones: [],
    items: [],
    inven: [],
    tasks: []
  }
  var _inConsoleHook  = false
  var _copyResetTimer = null
  var _savedPosition  = null
  var HEADER_CLEARANCE = 48
  var FOOTER_CLEARANCE = 20

  function _pad2(n) {
    return n < 10 ? "0" + n : String(n)
  }

  function _pad3(n) {
    if (n < 10)  return "00" + n
    if (n < 100) return "0" + n
    return String(n)
  }

  function _formatTime(date) {
    var d = date || new Date()
    return _pad2(d.getHours()) + ":" + _pad2(d.getMinutes()) + ":" + _pad2(d.getSeconds()) + "." + _pad3(d.getMilliseconds())
  }

  function _isValidLatLng(loc) {
    return !!(
      loc &&
      typeof loc.lat === "number" && isFinite(loc.lat) && Math.abs(loc.lat) <= 90 &&
      typeof loc.lng === "number" && isFinite(loc.lng) && Math.abs(loc.lng) <= 180
    )
  }

  function _getPlayerLocationSafe() {
    try {
      if (typeof mMAP.getPlayerLocation === "function") {
        var ml = mMAP.getPlayerLocation()
        if (_isValidLatLng(ml))
          return { lat: ml.lat, lng: ml.lng }
      }
    } catch (e) {
      // ignore
    }
    try {
      if (typeof mGPS.getPlayerLocation === "function") {
        var gl = mGPS.getPlayerLocation()
        if (_isValidLatLng(gl))
          return { lat: gl.lat, lng: gl.lng }
      }
    } catch (e) {
      // ignore
    }
    return null
  }

  function _distanceMeters(p1, p2) {
    if (!_isValidLatLng(p1) || !_isValidLatLng(p2))
      return null
    var R = 6371000
    var toRad = Math.PI / 180
    var dLat = (p2.lat - p1.lat) * toRad
    var dLng = (p2.lng - p1.lng) * toRad
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(p1.lat * toRad) * Math.cos(p2.lat * toRad) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2)
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
    var meters = R * c
    return isFinite(meters) ? meters : null
  }

  function _formatDistance(meters) {
    if (meters === null || meters === undefined || !isFinite(meters))
      return "—"
    return Math.round(meters).toLocaleString() + " m"
  }

  function _formatCoords(loc, decimals) {
    if (!_isValidLatLng(loc))
      return "—"
    var d = typeof decimals === "number" ? decimals : 5
    return loc.lat.toFixed(d) + ", " + loc.lng.toFixed(d)
  }

  function _stringifyArg(arg) {
    if (arg === null)      return "null"
    if (arg === undefined) return "undefined"
    if (typeof arg === "string") return arg
    if (arg instanceof Error) {
      return (arg.name ? arg.name + ": " : "") + (arg.message || String(arg))
    }
    if (typeof arg === "object") {
      try {
        return JSON.stringify(arg)
      } catch (e) {
        return String(arg)
      }
    }
    return String(arg)
  }

  function _getCartridgeInfoSafe() {
    var reader = null
    try {
      reader = (mRDR && typeof mRDR.getReader === "function") ? mRDR.getReader() : null
    } catch (e) {
      reader = null
    }
    if (!reader)
      return null

    var info = {
      type    : null,
      filename: null,
      name    : null,
      author  : null,
      version : null,
      activity: null,
      locless : null,
      player  : null,
      remote  : null,
      mediaCount: null
    }

    try {
      if (typeof reader.getCartType === "function") {
        var t = reader.getCartType()
        if (t === reader.TYPE_GWC)      info.type = "GWC"
        else if (t === reader.TYPE_GWZ) info.type = "GWZ"
        else if (t === reader.TYPE_SRC) info.type = "SRC"
        else if (t !== undefined)       info.type = String(t)
      }
    } catch (e) {}

    try {
      if (typeof mRDR.isRemote === "function")
        info.remote = !!mRDR.isRemote()
    } catch (e) {}

    try {
      if (typeof reader.getCartFilename === "function")
        info.filename = reader.getCartFilename() || null
    } catch (e) {}

    try {
      if (typeof reader.getCartMetaData === "function") {
        var meta = reader.getCartMetaData()
        if (meta && typeof meta === "object") {
          if (meta.name     !== undefined) info.name     = meta.name
          if (meta.author   !== undefined) info.author   = meta.author
          if (meta.version  !== undefined) info.version  = meta.version
          if (meta.activity !== undefined) info.activity = meta.activity
          if (meta.locless  !== undefined) info.locless  = !!meta.locless
        }
      }
    } catch (e) {}

    try {
      if (typeof reader.getPlayerName === "function")
        info.player = reader.getPlayerName() || null
    } catch (e) {}

    try {
      if (typeof reader.getMediasList === "function") {
        var list = reader.getMediasList()
        if (Array.isArray(list))
          info.mediaCount = list.length
      }
    } catch (e) {}

    return info
  }

  function _normalizeRuntimeList(list) {
    if (!Array.isArray(list))
      return []
    var out = []
    for (var i = 0; i < list.length; i++) {
      var item = list[i]
      if (!item || typeof item !== "object")
        continue
      out.push({
        idx        : item.idx !== undefined ? item.idx : null,
        className  : item.class || null,
        name       : item.name || "(unnamed)",
        complete   : !!item.complete,
        distance   : (typeof item.distance === "number" && isFinite(item.distance)) ? Math.round(item.distance) : null,
        bearing    : (typeof item.bearing === "number" && isFinite(item.bearing)) ? Math.round(item.bearing) : null,
        commandCount: Array.isArray(item.commands) ? item.commands.length : 0
      })
    }
    return out
  }

  function _getZonesSafe() {
    try {
      if (typeof mMAP.getZones === "function") {
        var list = mMAP.getZones()
        if (Array.isArray(list))
          return list
      }
    } catch (e) {}
    return []
  }

  function _getActiveLayerSafe() {
    try {
      if (typeof mMAP.getActiveBaseLayer === "function")
        return mMAP.getActiveBaseLayer() || "Unknown"
    } catch (e) {}
    return "Unknown"
  }

  function _buildDiagnosticSnapshot() {
    var playerLoc = _getPlayerLocationSafe()
    var rawZones  = _getZonesSafe()
    var zonesOut  = []

    for (var i = 0; i < rawZones.length; i++) {
      var z = rawZones[i]
      if (!z)
        continue
      var dist = _distanceMeters(playerLoc, z.center)
      zonesOut.push({
        idx           : z.idx,
        name          : z.name || ("Zone #" + z.idx),
        active        : !!z.active,
        visible       : !!z.visible,
        center        : z.center ? { lat: z.center.lat, lng: z.center.lng } : null,
        pointCount    : Array.isArray(z.points) ? z.points.length : 0,
        distanceMeters: dist !== null ? Math.round(dist) : null
      })
    }

    return {
      timestamp     : new Date().toISOString(),
      player        : playerLoc ? { lat: playerLoc.lat, lng: playerLoc.lng } : null,
      activeMapLayer: _getActiveLayerSafe(),
      emulatorState : _emuState,
      cartridge     : _getCartridgeInfoSafe(),
      zones         : zonesOut,
      runtimeObjects: {
        tasks             : _runtimeObjects.tasks.slice(),
        inventory         : _runtimeObjects.inven.slice(),
        items             : _runtimeObjects.items.slice(),
        activeVisibleZones: _runtimeObjects.zones.slice()
      },
      logEntriesCount: _logs.length
    }
  }

  function _copyTextToClipboard(text, cb) {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      navigator.clipboard.writeText(text).then(
        function() { cb(true) },
        function() { cb(_copyFallback(text)) }
      )
      return
    }
    cb(_copyFallback(text))
  }

  function _copyFallback(text) {
    try {
      var ta = document.createElement("textarea")
      ta.value = text
      ta.setAttribute("readonly", "")
      ta.style.position = "fixed"
      ta.style.top = "-9999px"
      ta.style.left = "-9999px"
      document.body.appendChild(ta)
      ta.select()
      var ok = document.execCommand("copy")
      document.body.removeChild(ta)
      return !!ok
    } catch (e) {
      return false
    }
  }

  var ViewInspector = Backbone.View.extend({
    el: "#id-inspector",

    initialize: function() {
      this._buildDOM()
      this._initFloatingDialog()
      this._bindHeaderToggle()
      this._installConsoleCapture()
      this._bindRuntimeEvents()
      this._renderAll()
    },

    _buildDOM: function() {
      var root = this.el
      if (!root)
        return
      while (root.firstChild)
        root.removeChild(root.firstChild)

      // Top bar (drag handle)
      var header = document.createElement("div")
      header.className = "inspector-header"
      this._headerEl = header

      var titleWrap = document.createElement("div")
      titleWrap.className = "inspector-title"
      var icon = document.createElement("i")
      icon.className = "fa fa-bug"
      icon.setAttribute("aria-hidden", "true")
      titleWrap.appendChild(icon)
      var titleText = document.createElement("span")
      titleText.textContent = "Inspector & Event Log"
      titleWrap.appendChild(titleText)
      header.appendChild(titleWrap)

      var actions = document.createElement("div")
      actions.className = "inspector-actions"

      var refreshBtn = document.createElement("button")
      refreshBtn.type = "button"
      refreshBtn.className = "inspector-btn"
      refreshBtn.title = "Refresh live state"
      var refreshIco = document.createElement("i")
      refreshIco.className = "fa fa-refresh"
      refreshIco.setAttribute("aria-hidden", "true")
      refreshBtn.appendChild(refreshIco)
      var refreshTxt = document.createElement("span")
      refreshTxt.textContent = "Refresh"
      refreshBtn.appendChild(refreshTxt)
      actions.appendChild(refreshBtn)
      this._refreshBtn = refreshBtn

      var copyBtn = document.createElement("button")
      copyBtn.type = "button"
      copyBtn.className = "inspector-btn inspector-btn-primary"
      copyBtn.title = "Copy diagnostic JSON snapshot to clipboard"
      var copyIco = document.createElement("i")
      copyIco.className = "fa fa-copy"
      copyIco.setAttribute("aria-hidden", "true")
      copyBtn.appendChild(copyIco)
      var copyTxt = document.createElement("span")
      copyTxt.textContent = "Copy JSON"
      copyBtn.appendChild(copyTxt)
      actions.appendChild(copyBtn)
      this._copyBtn = copyBtn
      this._copyIco = copyIco
      this._copyTxt = copyTxt

      var closeBtn = document.createElement("button")
      closeBtn.type = "button"
      closeBtn.className = "inspector-close"
      closeBtn.title = "Close Inspector"
      closeBtn.setAttribute("aria-label", "Close Inspector")
      closeBtn.textContent = "\u00d7"
      actions.appendChild(closeBtn)
      this._closeBtn = closeBtn

      header.appendChild(actions)
      root.appendChild(header)

      // Summary bar (Player, Map Layer, Cartridge)
      var summary = document.createElement("div")
      summary.className = "inspector-summary"
      this._summaryEl = summary
      root.appendChild(summary)

      // Main split body
      var body = document.createElement("div")
      body.className = "inspector-body"

      // Section 1: Live State (Zones + Tasks/Inventory/Items)
      var stateSec = document.createElement("div")
      stateSec.className = "inspector-section inspector-state-section"

      var stateHeader = document.createElement("div")
      stateHeader.className = "inspector-section-header"
      var stateTitle = document.createElement("span")
      stateTitle.textContent = "Live Zones & Runtime State"
      stateHeader.appendChild(stateTitle)
      var zoneCountBadge = document.createElement("span")
      zoneCountBadge.className = "inspector-pill"
      zoneCountBadge.textContent = "0 zones"
      stateHeader.appendChild(zoneCountBadge)
      this._zoneCountBadge = zoneCountBadge
      stateSec.appendChild(stateHeader)

      var stateBody = document.createElement("div")
      stateBody.className = "inspector-scroll inspector-state-content"
      this._stateBodyEl = stateBody
      stateSec.appendChild(stateBody)
      body.appendChild(stateSec)

      // Section 2: Event & Console Log Stream
      var logSec = document.createElement("div")
      logSec.className = "inspector-section inspector-log-section"

      var logHeader = document.createElement("div")
      logHeader.className = "inspector-section-header inspector-log-toolbar"

      var filtersWrap = document.createElement("div")
      filtersWrap.className = "inspector-filters"

      this._filterBtns = {}
      var filterDefs = [
        { key: "all"   , label: "All"    },
        { key: "zones" , label: "Zones"  },
        { key: "errors", label: "Errors" }
      ]
      var self = this
      for (var i = 0; i < filterDefs.length; i++) {
        (function(def) {
          var b = document.createElement("button")
          b.type = "button"
          b.className = "inspector-filter-btn" + (def.key === _activeFilter ? " is-active" : "")
          b.setAttribute("data-filter", def.key)
          b.textContent = def.label
          b.addEventListener("click", function() {
            self._setFilter(def.key)
          })
          filtersWrap.appendChild(b)
          self._filterBtns[def.key] = b
        })(filterDefs[i])
      }
      logHeader.appendChild(filtersWrap)

      var clearBtn = document.createElement("button")
      clearBtn.type = "button"
      clearBtn.className = "inspector-btn inspector-btn-subtle"
      clearBtn.title = "Clear log stream"
      var clearIco = document.createElement("i")
      clearIco.className = "fa fa-trash-o"
      clearIco.setAttribute("aria-hidden", "true")
      clearBtn.appendChild(clearIco)
      var clearTxt = document.createElement("span")
      clearTxt.textContent = "Clear"
      clearBtn.appendChild(clearTxt)
      clearBtn.addEventListener("click", function() {
        _logs = []
        self._renderLogs()
      })
      logHeader.appendChild(clearBtn)

      logSec.appendChild(logHeader)

      var logList = document.createElement("div")
      logList.className = "inspector-scroll inspector-log-list"
      this._logListEl = logList
      logSec.appendChild(logList)

      body.appendChild(logSec)
      root.appendChild(body)

      // Wire action buttons
      refreshBtn.addEventListener("click", function() {
        self._renderAll()
      })

      copyBtn.addEventListener("click", function() {
        self._handleCopyJSON()
      })

      closeBtn.addEventListener("click", function() {
        self.setOpen(false)
      })
    },

    _getViewportSize: function() {
      var vw = (typeof window !== "undefined" && window.innerWidth) ||
        (document.documentElement && document.documentElement.clientWidth) || 1024
      var vh = (typeof window !== "undefined" && window.innerHeight) ||
        (document.documentElement && document.documentElement.clientHeight) || 768
      return { width: vw, height: vh }
    },

    _clampPosition: function(left, top) {
      var vp = this._getViewportSize()
      var elW = (this.el && this.el.offsetWidth) ? this.el.offsetWidth : Math.min(420, Math.floor(vp.width * 0.95))
      var headerH = (this._headerEl && this._headerEl.offsetHeight) ? this._headerEl.offsetHeight : 38
      var pad = 8

      var minLeft = pad
      var maxLeft = Math.max(minLeft, vp.width - elW - pad)
      var minTop  = HEADER_CLEARANCE
      var maxTop  = Math.max(minTop, vp.height - FOOTER_CLEARANCE - headerH)

      return {
        left: Math.round(Math.min(Math.max(left, minLeft), maxLeft)),
        top : Math.round(Math.min(Math.max(top,  minTop ), maxTop ))
      }
    },

    _applyFloatingSize: function() {
      var vp = this._getViewportSize()
      var maxW = Math.max(260, Math.floor(vp.width * 0.95))
      var maxH = Math.max(240, vp.height - HEADER_CLEARANCE - FOOTER_CLEARANCE - 24)
      var width  = Math.min(420, maxW)
      var height = Math.min(540, maxH)

      this.$el.css({
        width : width + "px",
        height: height + "px",
        right : "auto",
        bottom: "auto"
      })
      return { width: width, height: height }
    },

    _computeInitialPosition: function(size) {
      var vp = this._getViewportSize()
      var elW = (size && size.width) || (this.el && this.el.offsetWidth) || 420
      var left = vp.width - elW - 16
      var top  = HEADER_CLEARANCE + 48

      // Avoid covering the Emulator dialog if it is open on the right edge
      try {
        var $emulDlg = $("#id-emul").closest(".ui-dialog:visible")
        if ($emulDlg && $emulDlg.length && $emulDlg[0] && typeof $emulDlg[0].getBoundingClientRect === "function") {
          var rect = $emulDlg[0].getBoundingClientRect()
          var overlapsHoriz = left < rect.right && (left + elW) > rect.left
          var overlapsVert  = top < rect.bottom && (top + 200) > rect.top
          if (overlapsHoriz && overlapsVert) {
            if (rect.left - elW - 12 >= 56) {
              left = rect.left - elW - 12
            } else {
              left = Math.max(56, rect.left - 32)
              top  = Math.min(vp.height - 260, rect.top + 36)
            }
          }
        }
      } catch (e) {
        // Ignore DOM measurement errors in headless/stub environments
      }

      return this._clampPosition(left, top)
    },

    _setFloatingPosition: function(pos) {
      if (!pos)
        return
      var clamped = this._clampPosition(pos.left, pos.top)
      _savedPosition = clamped
      this.$el.css({
        left  : clamped.left + "px",
        top   : clamped.top + "px",
        right : "auto",
        bottom: "auto"
      })
    },

    _bringToFront: function() {
      if (!this.$el)
        return
      var maxZ = 1100
      try {
        var $siblings = this.$el.siblings(".ui-front:visible")
        if ($siblings && typeof $siblings.each === "function") {
          $siblings.each(function() {
            var z = parseInt($(this).css("z-index"), 10)
            if (isFinite(z) && z > maxZ)
              maxZ = z
          })
        }
        var currentZ = parseInt(this.$el.css("z-index"), 10)
        if (!isFinite(currentZ) || currentZ <= maxZ)
          this.$el.css("z-index", maxZ + 1)
      } catch (e) {
        this.$el.css("z-index", maxZ + 1)
      }
    },

    _initFloatingDialog: function() {
      var self = this
      if (!this.$el)
        return

      this.$el.addClass("ui-front")

      // Clicking or touching anywhere on Inspector brings it above Emulator / Lua console
      this.$el.on("mousedown.webwigoInspector touchstart.webwigoInspector", function() {
        self._bringToFront()
      })

      // Reuse jQuery UI draggable (same drag engine used by the Emulator dialog)
      if (typeof this.$el.draggable === "function") {
        this.$el.draggable({
          handle: ".inspector-header",
          cancel: "button, a, input, select, textarea, .inspector-btn, .inspector-close",
          scroll: false,
          start : function() {
            self._bringToFront()
            self.$el.addClass("is-dragging").css({
              right : "auto",
              bottom: "auto"
            })
          },
          drag  : function(event, ui) {
            if (!ui || !ui.position)
              return
            var clamped = self._clampPosition(ui.position.left, ui.position.top)
            ui.position.left = clamped.left
            ui.position.top  = clamped.top
          },
          stop  : function(event, ui) {
            self.$el.removeClass("is-dragging")
            if (ui && ui.position) {
              self._setFloatingPosition(ui.position)
            }
          }
        })
      }

      // Keep floating dialog clamped within viewport on resize
      var handleResize = _.throttle(function() {
        if (!_isOpen)
          return
        self._applyFloatingSize()
        if (_savedPosition) {
          self._setFloatingPosition(_savedPosition)
        } else {
          self._setFloatingPosition(self._computeInitialPosition())
        }
      }, 100)

      $(window).on("resize.webwigoInspector", handleResize)
      this.listenTo(App, "evt-app-on-window-resize", handleResize)
    },

    _bindHeaderToggle: function() {
      var self = this
      $("#id-tab-btn-inspector").on("click", function(e) {
        e.preventDefault()
        self.setOpen(!_isOpen)
      })

      $(document).on("keydown.webwigoInspector", function(e) {
        if (_isOpen && e && (e.key === "Escape" || e.keyCode === 27))
          self.setOpen(false)
      })
    },

    setOpen: function(open) {
      _isOpen = !!open
      var $btn = $("#id-tab-btn-inspector")
      if (_isOpen) {
        this.$el.addClass("is-open").attr("aria-hidden", "false")
        $btn.addClass("inspector-nav-active").attr("aria-expanded", "true")
        var size = this._applyFloatingSize()
        if (_savedPosition) {
          this._setFloatingPosition(_savedPosition)
        } else {
          this._setFloatingPosition(this._computeInitialPosition(size))
        }
        this._bringToFront()
        this._renderAll()
      } else {
        this.$el.removeClass("is-open is-dragging").attr("aria-hidden", "true")
        $btn.removeClass("inspector-nav-active").attr("aria-expanded", "false")
      }
    },

    _setFilter: function(filterKey) {
      _activeFilter = filterKey
      var keys = Object.keys(this._filterBtns || {})
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i]
        var btn = this._filterBtns[k]
        if (!btn)
          continue
        if (k === filterKey)
          btn.classList.add("is-active")
        else
          btn.classList.remove("is-active")
      }
      this._renderLogs()
    },

    _handleCopyJSON: function() {
      var self = this
      var json = ""
      try {
        json = JSON.stringify(_buildDiagnosticSnapshot(), null, 2)
      } catch (e) {
        json = JSON.stringify({ error: "Failed to serialize snapshot", message: String(e) }, null, 2)
      }

      _copyTextToClipboard(json, function(ok) {
        if (_copyResetTimer) {
          clearTimeout(_copyResetTimer)
          _copyResetTimer = null
        }
        if (self._copyTxt && self._copyIco && self._copyBtn) {
          self._copyTxt.textContent = ok ? "Copied!" : "Copy failed"
          self._copyIco.className = ok ? "fa fa-check" : "fa fa-times"
          self._copyBtn.classList.toggle("is-copied", !!ok)
          _copyResetTimer = setTimeout(function() {
            self._copyTxt.textContent = "Copy JSON"
            self._copyIco.className = "fa fa-copy"
            self._copyBtn.classList.remove("is-copied")
            _copyResetTimer = null
          }, 2000)
        }
      })
    },

    _addLog: function(category, level, source, message) {
      _logSeq += 1
      _logs.unshift({
        id      : _logSeq,
        time    : _formatTime(new Date()),
        category: category || "event", // "zones" | "event" | "audio" | "console"
        level   : level || "info",     // "info" | "warn" | "error"
        source  : source || "app",
        message : String(message || "")
      })
      if (_logs.length > MAX_LOG_ENTRIES)
        _logs.length = MAX_LOG_ENTRIES

      if (_isOpen)
        this._renderLogs()
    },

    _installConsoleCapture: function() {
      if (typeof window === "undefined" || window.__webwigoInspectorConsoleHooked)
        return
      window.__webwigoInspectorConsoleHooked = true

      var self = this
      if (typeof console !== "undefined") {
        var origWarn  = typeof console.warn  === "function" ? console.warn  : null
        var origError = typeof console.error === "function" ? console.error : null

        if (origWarn) {
          console.warn = function() {
            if (!_inConsoleHook) {
              _inConsoleHook = true
              try {
                var parts = []
                for (var i = 0; i < arguments.length; i++)
                  parts.push(_stringifyArg(arguments[i]))
                self._addLog("console", "warn", "console.warn", parts.join(" "))
              } catch (e) {
                // never break caller
              } finally {
                _inConsoleHook = false
              }
            }
            return origWarn.apply(console, arguments)
          }
        }

        if (origError) {
          console.error = function() {
            if (!_inConsoleHook) {
              _inConsoleHook = true
              try {
                var parts = []
                for (var i = 0; i < arguments.length; i++)
                  parts.push(_stringifyArg(arguments[i]))
                self._addLog("console", "error", "console.error", parts.join(" "))
              } catch (e) {
                // never break caller
              } finally {
                _inConsoleHook = false
              }
            }
            return origError.apply(console, arguments)
          }
        }
      }

      window.addEventListener("error", function(ev) {
        try {
          var msg = (ev && ev.message) ? ev.message : "Unhandled runtime error"
          self._addLog("console", "error", "window.error", msg)
        } catch (e) {}
      })

      window.addEventListener("unhandledrejection", function(ev) {
        try {
          var reason = ev && ev.reason ? _stringifyArg(ev.reason) : "Unhandled promise rejection"
          self._addLog("console", "error", "promise", reason)
        } catch (e) {}
      })
    },

    _bindRuntimeEvents: function() {
      var self = this
      var scheduleStateRender = _.throttle(function() {
        if (_isOpen)
          self._renderState()
      }, 200)

      // Cartridge reader events
      this.listenTo(mRDR, "evt-gwx-loaded", function(gwx) {
        _emuState = "loaded"
        var info = _getCartridgeInfoSafe()
        var label = (info && (info.name || info.filename)) ? (info.name || info.filename) : "cartridge"
        var typeTag = (info && info.type) ? " [" + info.type + "]" : ""
        self._addLog("event", "info", "reader", "Cartridge loaded: " + label + typeTag)
        scheduleStateRender()
      })

      // Emulator lifecycle events
      this.listenTo(mEMU, "evt-emu-started", function() {
        _emuState = "loaded"
        _runtimeObjects = { zones: [], items: [], inven: [], tasks: [] }
        self._addLog("event", "info", "emu", "Emulator ready (splash screen)")
        scheduleStateRender()
      })

      this.listenTo(mEMU, "evt-emu-cartridge-playing", function() {
        _emuState = "playing"
        self._addLog("event", "info", "emu", "Cartridge started playing")
        scheduleStateRender()
      })

      this.listenTo(mEMU, "evt-emu-stopped", function() {
        _emuState = "stopped"
        _runtimeObjects = { zones: [], items: [], inven: [], tasks: [] }
        self._addLog("event", "info", "emu", "Emulator stopped")
        scheduleStateRender()
      })

      this.listenTo(mEMU, "evt-emu-println", function(msg) {
        if (msg === undefined || msg === null)
          return
        var text = String(msg).trim()
        if (!text)
          return
        var isErr = /^ERROR\b/i.test(text) || /lua error|stack traceback/i.test(text)
        var isZone = /\bZone\b/i.test(text)
        self._addLog(isZone ? "zones" : "event", isErr ? "error" : "info", "lua", text)
      })

      // Map & zone events
      this.listenTo(mMAP, "evt-map-start", function(loc) {
        self._addLog("event", "info", "map", "Map start location set to " + _formatCoords(loc, 5))
        scheduleStateRender()
      })

      this.listenTo(mMAP, "evt-map-reset", function() {
        _runtimeObjects = { zones: [], items: [], inven: [], tasks: [] }
        self._addLog("zones", "info", "map", "Map zones reset")
        scheduleStateRender()
      })

      this.listenTo(mMAP, "evt-map-insert-zone", function(zone) {
        var name = (zone && zone.name) ? zone.name : ("Zone #" + (zone ? zone.idx : "?"))
        var vis = (zone && zone.visible) ? "visible" : "hidden"
        var pts = (zone && Array.isArray(zone.points)) ? zone.points.length : 0
        self._addLog("zones", "info", "zone.insert", name + " (" + vis + ", " + pts + " pts)")
        scheduleStateRender()
      })

      this.listenTo(mMAP, "evt-map-remove-zone", function(zone) {
        var name = (zone && zone.name) ? zone.name : ("Zone #" + (zone ? zone.idx : "?"))
        var state = (zone && zone.active) ? "hidden" : "inactive"
        self._addLog("zones", "info", "zone.remove", name + " (" + state + ")")
        scheduleStateRender()
      })

      this.listenTo(mMAP, "evt-map-zones-updated", function() {
        scheduleStateRender()
      })

      this.listenTo(mMAP, "evt-map-set-player-location", function() {
        scheduleStateRender()
      })

      this.listenTo(mMAP, "evt-map-base-layer-change", function(layerName) {
        self._addLog("event", "info", "map", "Base layer changed to " + layerName)
        scheduleStateRender()
      })

      // Wherigo runtime events
      this.listenTo(mWIG, "evt-wig-cartridge-loaded", function() {
        self._addLog("event", "info", "wig", "Lua cartridge initialized")
        scheduleStateRender()
      })

      this.listenTo(mWIG, "evt-wig-cartridge-complete", function() {
        self._addLog("event", "info", "wig", "Cartridge completed")
        scheduleStateRender()
      })

      this.listenTo(mWIG, "evt-wig-refresh-objects", function(obj) {
        if (obj && typeof obj === "object") {
          _runtimeObjects = {
            zones: _normalizeRuntimeList(obj.zones),
            items: _normalizeRuntimeList(obj.items),
            inven: _normalizeRuntimeList(obj.inven),
            tasks: _normalizeRuntimeList(obj.tasks)
          }
          self._addLog(
            "zones",
            "info",
            "wig.state",
            "Objects refreshed: " +
              _runtimeObjects.zones.length + " visible zones, " +
              _runtimeObjects.tasks.length + " tasks, " +
              _runtimeObjects.inven.length + " inventory, " +
              _runtimeObjects.items.length + " nearby items"
          )
          scheduleStateRender()
        }
      })

      this.listenTo(mWIG, "evt-wig-playaudio", function(src, id) {
        var name = ""
        try {
          if (typeof mWIG.getMediaName === "function" && id !== undefined)
            name = mWIG.getMediaName(id) || ""
        } catch (e) {}
        self._addLog("audio", "info", "audio.play", "Play audio" + (name ? ": " + name : (id !== undefined ? " (#" + id + ")" : "")))
      })

      this.listenTo(mWIG, "evt-wig-stopsound", function() {
        self._addLog("audio", "info", "audio.stop", "StopSound requested")
      })

      this.listenTo(mWIG, "evt-wig-messagebox", function(txt) {
        var snippet = String(txt || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
        if (snippet.length > 72)
          snippet = snippet.slice(0, 72) + "…"
        self._addLog("event", "info", "wig.dialog", "MessageBox" + (snippet ? ": " + snippet : ""))
      })

      this.listenTo(mWIG, "evt-wig-getinput", function(txt, media, type) {
        self._addLog("event", "info", "wig.input", "GetInput (" + (type || "text") + ")")
      })

      this.listenTo(mWIG, "evt-wig-showscreen", function(idxScreen) {
        self._addLog("event", "info", "wig.screen", "ShowScreen (" + idxScreen + ")")
      })
    },

    _renderAll: function() {
      this._renderState()
      this._renderLogs()
    },

    _renderState: function() {
      if (!this._summaryEl || !this._stateBodyEl)
        return

      var playerLoc = _getPlayerLocationSafe()
      var layerName = _getActiveLayerSafe()
      var cart      = _getCartridgeInfoSafe()
      var zones     = _getZonesSafe()

      // 1. Summary bar
      while (this._summaryEl.firstChild)
        this._summaryEl.removeChild(this._summaryEl.firstChild)

      var cartLabel = "No cartridge"
      if (cart) {
        cartLabel = cart.name || cart.filename || (cart.type ? cart.type + " cartridge" : "Loaded")
        if (cart.type)
          cartLabel += " (" + cart.type + ")"
      }

      var summaryItems = [
        { k: "Player", v: _formatCoords(playerLoc, 6) },
        { k: "Map",    v: layerName },
        { k: "Cart",   v: cartLabel + " · " + _emuState }
      ]
      for (var i = 0; i < summaryItems.length; i++) {
        var row = document.createElement("div")
        row.className = "inspector-kv"
        var kEl = document.createElement("span")
        kEl.className = "inspector-k"
        kEl.textContent = summaryItems[i].k
        var vEl = document.createElement("span")
        vEl.className = "inspector-v"
        vEl.textContent = summaryItems[i].v
        vEl.title = summaryItems[i].v
        row.appendChild(kEl)
        row.appendChild(vEl)
        this._summaryEl.appendChild(row)
      }

      if (this._zoneCountBadge)
        this._zoneCountBadge.textContent = zones.length + (zones.length === 1 ? " zone" : " zones")

      // 2. State body
      var container = this._stateBodyEl
      while (container.firstChild)
        container.removeChild(container.firstChild)

      // Sub-block A: Loaded Zones
      var zTitle = document.createElement("div")
      zTitle.className = "inspector-subhead"
      zTitle.textContent = "Zones (" + zones.length + ")"
      container.appendChild(zTitle)

      if (zones.length === 0) {
        var zEmpty = document.createElement("div")
        zEmpty.className = "inspector-empty"
        zEmpty.textContent = "No zones loaded yet."
        container.appendChild(zEmpty)
      } else {
        for (var zi = 0; zi < zones.length; zi++) {
          var z = zones[zi]
          if (!z) continue
          var zRow = document.createElement("div")
          zRow.className = "inspector-zone-row"

          var zTop = document.createElement("div")
          zTop.className = "inspector-zone-top"

          var zName = document.createElement("span")
          zName.className = "inspector-zone-name"
          zName.textContent = z.name || ("Zone #" + z.idx)
          zName.title = zName.textContent
          zTop.appendChild(zName)

          var zBadge = document.createElement("span")
          if (z.active && z.visible) {
            zBadge.className = "webwigo-zone-badge is-active"
            zBadge.textContent = "Active"
          } else if (z.active) {
            zBadge.className = "webwigo-zone-badge is-hidden"
            zBadge.textContent = "Hidden"
          } else {
            zBadge.className = "webwigo-zone-badge is-inactive"
            zBadge.textContent = "Inactive"
          }
          zTop.appendChild(zBadge)
          zRow.appendChild(zTop)

          var zMeta = document.createElement("div")
          zMeta.className = "inspector-zone-meta"
          var dist = _distanceMeters(playerLoc, z.center)
          var ptCount = Array.isArray(z.points) ? z.points.length : 0
          zMeta.textContent =
            _formatCoords(z.center, 5) +
            " · " + _formatDistance(dist) +
            " · " + ptCount + " pts"
          zRow.appendChild(zMeta)

          container.appendChild(zRow)
        }
      }

      // Sub-block B: Tasks
      var tasks = _runtimeObjects.tasks || []
      var tTitle = document.createElement("div")
      tTitle.className = "inspector-subhead"
      tTitle.textContent = "Tasks (" + tasks.length + ")"
      container.appendChild(tTitle)

      if (tasks.length === 0) {
        var tEmpty = document.createElement("div")
        tEmpty.className = "inspector-empty"
        tEmpty.textContent = "No active tasks."
        container.appendChild(tEmpty)
      } else {
        for (var ti = 0; ti < tasks.length; ti++) {
          var t = tasks[ti]
          var tRow = document.createElement("div")
          tRow.className = "inspector-obj-row"
          var tName = document.createElement("span")
          tName.className = "inspector-obj-name"
          tName.textContent = t.name
          var tBadge = document.createElement("span")
          tBadge.className = "webwigo-zone-badge " + (t.complete ? "is-active" : "is-hidden")
          tBadge.textContent = t.complete ? "Done" : "Open"
          tRow.appendChild(tName)
          tRow.appendChild(tBadge)
          container.appendChild(tRow)
        }
      }

      // Sub-block C: Inventory & Nearby Objects
      var inven = _runtimeObjects.inven || []
      var items = _runtimeObjects.items || []
      var oTitle = document.createElement("div")
      oTitle.className = "inspector-subhead"
      oTitle.textContent = "Inventory (" + inven.length + ") & Nearby (" + items.length + ")"
      container.appendChild(oTitle)

      if (inven.length === 0 && items.length === 0) {
        var oEmpty = document.createElement("div")
        oEmpty.className = "inspector-empty"
        oEmpty.textContent = "No inventory or nearby objects."
        container.appendChild(oEmpty)
      } else {
        for (var ii = 0; ii < inven.length; ii++) {
          var inv = inven[ii]
          var invRow = document.createElement("div")
          invRow.className = "inspector-obj-row"
          var invName = document.createElement("span")
          invName.className = "inspector-obj-name"
          invName.textContent = inv.name
          var invMeta = document.createElement("span")
          invMeta.className = "inspector-obj-meta"
          invMeta.textContent = "Inventory" + (inv.commandCount ? " · " + inv.commandCount + " cmd" : "")
          invRow.appendChild(invName)
          invRow.appendChild(invMeta)
          container.appendChild(invRow)
        }
        for (var ni = 0; ni < items.length; ni++) {
          var it = items[ni]
          var itRow = document.createElement("div")
          itRow.className = "inspector-obj-row"
          var itName = document.createElement("span")
          itName.className = "inspector-obj-name"
          itName.textContent = it.name
          var itMeta = document.createElement("span")
          itMeta.className = "inspector-obj-meta"
          itMeta.textContent = (it.className === "ZCharacter" ? "Character" : "Item") +
            (it.distance !== null ? " · " + it.distance.toLocaleString() + " m" : "")
          itRow.appendChild(itName)
          itRow.appendChild(itMeta)
          container.appendChild(itRow)
        }
      }
    },

    _renderLogs: function() {
      if (!this._logListEl)
        return

      // Update filter button counts
      var zoneCount = 0
      var errCount  = 0
      for (var c = 0; c < _logs.length; c++) {
        if (_logs[c].category === "zones")
          zoneCount++
        if (_logs[c].level === "error" || _logs[c].level === "warn")
          errCount++
      }
      if (this._filterBtns) {
        if (this._filterBtns.all)    this._filterBtns.all.textContent    = "All (" + _logs.length + ")"
        if (this._filterBtns.zones)  this._filterBtns.zones.textContent  = "Zones (" + zoneCount + ")"
        if (this._filterBtns.errors) this._filterBtns.errors.textContent = "Errors (" + errCount + ")"
      }

      var listEl = this._logListEl
      while (listEl.firstChild)
        listEl.removeChild(listEl.firstChild)

      var shown = 0
      for (var i = 0; i < _logs.length; i++) {
        var entry = _logs[i]
        if (_activeFilter === "zones" && entry.category !== "zones")
          continue
        if (_activeFilter === "errors" && entry.level !== "error" && entry.level !== "warn")
          continue

        shown++
        var row = document.createElement("div")
        row.className = "inspector-log-entry is-" + entry.level

        var head = document.createElement("div")
        head.className = "inspector-log-head"

        var timeEl = document.createElement("span")
        timeEl.className = "inspector-log-time"
        timeEl.textContent = entry.time
        head.appendChild(timeEl)

        var srcEl = document.createElement("span")
        srcEl.className = "inspector-log-source"
        srcEl.textContent = entry.source
        head.appendChild(srcEl)

        row.appendChild(head)

        var msgEl = document.createElement("div")
        msgEl.className = "inspector-log-msg"
        msgEl.textContent = entry.message
        row.appendChild(msgEl)

        listEl.appendChild(row)
      }

      if (shown === 0) {
        var empty = document.createElement("div")
        empty.className = "inspector-empty"
        empty.textContent = _logs.length === 0
          ? "No runtime events captured yet."
          : "No events match the selected filter."
        listEl.appendChild(empty)
      }
    }
  })

  // singleton
  var _instance
  return function getViewInspector() {
    return (_instance = (_instance || new ViewInspector()))
  }
})
