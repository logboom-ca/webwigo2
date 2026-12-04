/**
 * Copyright (C) 2019 Nicolas Bertin
 * Modifications Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * Modified by Michael Sweet:
 * - Added Web Audio API first-gesture unlock and HTMLMediaElement autoplay-policy error handling
 * - Added defensive promise/error handling around screenfull fullscreen toggles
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

var WEBWIGO_VERSION = "2.0.1"

//
// fullpage plugin sections
//
var SECTION_HOME = 1
var SECTION_CODE = 2
var SECTION_DATA = 3
var SECTION_CONF = 4
var SECTION_HELP = 5


define([
  "screenfull"
], function(screenfull) {

  var _this = {}

  var _audioUnlocked = false
  var _audioContext  = null

  function _initAudioAutoplaySupport() {
    // Gracefully handle autoplay policy rejections on any HTMLMediaElement.play() call
    if (
      typeof window !== "undefined" &&
      window.HTMLMediaElement &&
      window.HTMLMediaElement.prototype &&
      typeof window.HTMLMediaElement.prototype.play === "function" &&
      !window.HTMLMediaElement.prototype.__webwigoSafePlay
    ) {
      var origPlay = window.HTMLMediaElement.prototype.play
      window.HTMLMediaElement.prototype.play = function() {
        var result = origPlay.apply(this, arguments)
        if (result && typeof result.then === "function") {
          result.then(null, function(err) {
            if (err && err.name === "NotAllowedError") {
              console.warn("Audio playback blocked by browser autoplay policy until user interaction.")
            } else if (err && err.name !== "AbortError") {
              console.warn("Audio playback failed:", err.message || err)
            }
          })
        }
        return result
      }
      window.HTMLMediaElement.prototype.__webwigoSafePlay = true
    }

    // Unlock Web Audio on first user interaction (avoid eager AudioContext creation on load)
    var events = ["pointerdown", "click", "touchstart", "keydown"]
    var unlock = function() {
      if (_audioUnlocked)
        return
      _audioUnlocked = true

      try {
        var AudioCtx = window.AudioContext || window.webkitAudioContext
        if (AudioCtx) {
          if (!_audioContext)
            _audioContext = new AudioCtx()
          if (_audioContext.state === "suspended" && typeof _audioContext.resume === "function") {
            var res = _audioContext.resume()
            if (res && typeof res.catch === "function") {
              res.catch(function() {})
            }
          }
        }
      } catch (e) {
        // Ignore browsers without AudioContext support
      }

      for (var i = 0 ; i < events.length ; i++)
        document.removeEventListener(events[i], unlock, true)
    }

    for (var i = 0 ; i < events.length ; i++)
      document.addEventListener(events[i], unlock, true)
  }

  _this.isAudioUnlocked = function() {
    return _audioUnlocked
  }

  //
  // boot 1st stage (before fullpage rendering)
  //
  _this.init0 = function() {
    _initAudioAutoplaySupport()

    // fullscreen management (screenfull)
    if (screenfull.enabled) {
      $("#id-menu1-separator").show()
      $("#id-fullscreen-ico" ).addClass("fa-expand")

      $("#id-fullscreen-btn" ).show()
      $("#id-fullscreen-btn" ).click(function() {
        try {
          var res = screenfull.toggle()
          if (res && typeof res.catch === "function") {
            res.catch(function(err) {
              console.warn("Fullscreen toggle failed:", (err && err.message) ? err.message : err)
            })
          }
        } catch (err) {
          console.warn("Fullscreen toggle failed:", (err && err.message) ? err.message : err)
        }
      });

      document.addEventListener(screenfull.raw.fullscreenchange, function () {
        if (screenfull.isFullscreen)
          $("#id-fullscreen-ico").removeClass("fa-expand"  ).addClass("fa-compress")
        else
          $("#id-fullscreen-ico").removeClass("fa-compress").addClass("fa-expand")
      });
    }
  }

  //
  // propagate fullpage plugin events
  //
  _this.onSectionLeave = function(srcidx, dstidx, direction) {
    _this.trigger("evt-app-on-section-leave", srcidx, dstidx, direction)
  }

  _this.onSectionLoaded = function(anchor, index) {
    _this.trigger("evt-app-on-section-loaded", anchor, index)
  }

  _this.onWindowResize = function() {
    _this.trigger("evt-app-on-window-resize")
  }

  // extends module with Backbone Events
  _.extend(_this, Backbone.Events)
  return _this
});
