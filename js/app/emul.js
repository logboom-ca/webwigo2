/**
 * Copyright (C) 2019 Nicolas Bertin
 * Modifications Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * Modified by Michael Sweet:
 * - Made the Emulator dialog resizable, vertically scrollable, and viewport-clamped
 * - Isolated wheel/touch scrolling inside the Emulator dialog from fullPage.js
 * - Added Stop Audio buttons in the header bar and Emulator titlebar synchronized with active audio playback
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
  "lib/m_emu",
  "lib/m_gui",
  "lib/m_rdr",
  "app/app0"
], function(mEMU, mGUI, mRDR, App) {

  // emulator state (running = true / stopped = false)
  var _is_running = false

  // emulator window (dialog)
  var _emulvdlg   = undefined
  var HEADER_CLEARANCE = 48
  var FOOTER_CLEARANCE = 20

  function _getViewportSize() {
    var vw = (typeof window !== "undefined" && window.innerWidth) ||
      (document.documentElement && document.documentElement.clientWidth) || 1024
    var vh = (typeof window !== "undefined" && window.innerHeight) ||
      (document.documentElement && document.documentElement.clientHeight) || 768
    return { width: vw, height: vh }
  }

  function _syncEmulatorLayout() {
    if (!_emulvdlg || !_emulvdlg.length)
      return
    var $content = $("#id-emul")
    if (!$content.length || !$content.is(":visible"))
      return

    var dlgHeight   = _emulvdlg.innerHeight()
    var titleHeight = _emulvdlg.find(".ui-dialog-titlebar").outerHeight(true) || 36
    var available   = Math.max(120, Math.floor(dlgHeight - titleHeight - 6))
    $content.css({
      height   : available + "px",
      maxHeight: available + "px",
      width    : "auto",
      overflowY: "auto",
      overflowX: "hidden"
    })
  }

  function _clampEmulatorToViewport() {
    if (!_emulvdlg || !_emulvdlg.length || !_emulvdlg.is(":visible"))
      return
    var $content = $("#id-emul")
    if (!$content.length)
      return

    var vp   = _getViewportSize()
    var maxW = Math.max(280, Math.floor(vp.width * 0.95))
    var maxH = Math.max(240, vp.height - HEADER_CLEARANCE - FOOTER_CLEARANCE - 16)

    $content.dialog("option", {
      maxWidth : maxW,
      maxHeight: maxH
    })

    var curW = _emulvdlg.outerWidth()
    var curH = _emulvdlg.outerHeight()
    if (curW > maxW)
      $content.dialog("option", "width", maxW)
    if (curH > maxH)
      $content.dialog("option", "height", maxH)

    var pos     = _emulvdlg.offset()
    var titleH  = _emulvdlg.find(".ui-dialog-titlebar").outerHeight(true) || 36
    var dlgW    = _emulvdlg.outerWidth()
    var minLeft = 8
    var maxLeft = Math.max(minLeft, vp.width - dlgW - 8)
    var minTop  = HEADER_CLEARANCE
    var maxTop  = Math.max(minTop, vp.height - FOOTER_CLEARANCE - titleH)

    if (pos) {
      var clampedLeft = Math.round(Math.min(Math.max(pos.left, minLeft), maxLeft))
      var clampedTop  = Math.round(Math.min(Math.max(pos.top,  minTop ), maxTop ))
      _emulvdlg.css({
        left: clampedLeft + "px",
        top : clampedTop + "px"
      })
    }

    _syncEmulatorLayout()
  }

  // toggle play/stop button
  function _toggle_playstop(fl) {
    $("#id-tab-btn-playstop").toggleClass("disabled", false)
    $("#id-tab-btn-playstop i")
      .toggleClass("fa-stop" , ! fl)
      .toggleClass("fa-play" ,   fl)
  }

  // sync header & emulator Stop Audio buttons with active audio playback
  function _syncStopAudioButtons(state) {
    var playing = !!(state && state.playing)
    var name = (state && state.name) ? String(state.name) : ""
    var tip = name ? ("Stop audio (" + name + ")") : "Stop audio"

    $("#id-tab-item-stopaudio").toggle(playing)
    $("#id-tab-btn-stopaudio").attr("title", tip).attr("aria-label", tip)

    if (_emulvdlg && _emulvdlg.length) {
      _emulvdlg.find("#id-emul-stopaudio")
        .toggle(playing)
        .attr("title", tip)
        .attr("aria-label", tip)
    }
  }

  var ViewEmul = Backbone.View.extend({
    el        : $("#menu-left"),
    events    : {
      "click #id-tab-btn-playstop": function() {
        $.fn.fullpage.moveTo(SECTION_HOME)
        if (_is_running) {
          mEMU.Stop()
        } else {
          mEMU.Play()
        }
      },
      "click #id-tab-btn-stopaudio": function(e) {
        e.preventDefault()
        mGUI.StopAudio()
      },
    },
    initialize: function() {
      this.listenTo(mGUI, "evt-gui-audio-state", function(state) {
        _syncStopAudioButtons(state)
      })
      _syncStopAudioButtons({ playing: mGUI.isAudioPlaying && mGUI.isAudioPlaying(), name: "" })
      // fullpage plugin event: section leaved = hide/show emulator dialog
      this.listenTo(App, "evt-app-on-section-leave", function(srcidx, dstidx, direction) {
        if (_emulvdlg) {
          if (srcidx == SECTION_HOME)
            _emulvdlg.hide()
          if (dstidx == SECTION_HOME) {
            _emulvdlg.show()
            _clampEmulatorToViewport()
          }
        }
      })

      var handleResize = _.throttle(function() {
        _clampEmulatorToViewport()
      }, 100)
      $(window).on("resize.webwigoEmul", handleResize)
      this.listenTo(App, "evt-app-on-window-resize", handleResize)

      this.listenTo(mRDR, "evt-gwx-loaded", function(gwx) {
        if (_emulvdlg == undefined) {
          var vp   = _getViewportSize()
          var maxW = Math.max(280, Math.floor(vp.width * 0.95))
          var maxH = Math.max(240, vp.height - HEADER_CLEARANCE - FOOTER_CLEARANCE - 16)
          var initW = Math.min(420, maxW)
          var initH = Math.min(540, maxH)

          $("#id-emul").dialog({
            dialogClass: "webwigo-emul-dialog",
            position   : {
              my       : "right top",
              at       : "right-12 top+56",
              of       : window,
              collision: "fit"
            },
            width      : initW,
            height     : initH,
            minWidth   : 280,
            minHeight  : 240,
            maxWidth   : maxW,
            maxHeight  : maxH,
            resizable  : true,
            title      : "Emulator",
            open       : function() {
              _syncEmulatorLayout()
            },
            resize     : function() {
              _syncEmulatorLayout()
            },
            resizeStop : function() {
              _clampEmulatorToViewport()
            },
            drag       : function(event, ui) {
              if (!ui || !ui.position || !_emulvdlg)
                return
              var curVp  = _getViewportSize()
              var dlgW   = _emulvdlg.outerWidth()
              var titleH = _emulvdlg.find(".ui-dialog-titlebar").outerHeight(true) || 36
              var minL   = 8
              var maxL   = Math.max(minL, curVp.width - dlgW - 8)
              var minT   = HEADER_CLEARANCE
              var maxT   = Math.max(minT, curVp.height - FOOTER_CLEARANCE - titleH)
              ui.position.left = Math.round(Math.min(Math.max(ui.position.left, minL), maxL))
              ui.position.top  = Math.round(Math.min(Math.max(ui.position.top,  minT), maxT))
            }
          }).dialogExtend({
            titlebar   : "transparent",
            closable   : false,
            minimizable: true,
            restore    : function() {
              _clampEmulatorToViewport()
            }
          })
          _emulvdlg = $("#id-emul").dialog("widget")

          // Add Stop Audio button in the Emulator titlebar
          var $titlebar = _emulvdlg.find(".ui-dialog-titlebar")
          if ($titlebar.length && !$titlebar.find("#id-emul-stopaudio").length) {
            var $stopAudioBtn = $(
              '<button type="button" id="id-emul-stopaudio" class="webwigo-emul-stopaudio-btn" title="Stop audio" aria-label="Stop audio" style="display: none;">' +
                '<i class="fa fa-stop-circle"></i><span>Stop Audio</span>' +
              '</button>'
            )
            $stopAudioBtn.on("mousedown pointerdown", function(e) {
              e.stopPropagation()
            })
            $stopAudioBtn.on("click", function(e) {
              e.preventDefault()
              e.stopPropagation()
              mGUI.StopAudio()
            })
            $titlebar.append($stopAudioBtn)
          }

          // Prevent wheel/touch scrolling inside the emulator from being hijacked by fullPage.js
          _emulvdlg.on("wheel mousewheel DOMMouseScroll touchmove", function(e) {
            e.stopPropagation()
          })

          _clampEmulatorToViewport()
          mEMU.Create("#id-emul")
          _syncStopAudioButtons({ playing: mGUI.isAudioPlaying && mGUI.isAudioPlaying(), name: "" })
        }
        mEMU.Start()
        $.fn.fullpage.moveTo(SECTION_HOME)
      })

      this.listenTo(mEMU, "evt-emu-cartridge-playing", function() {
        _is_running = true
        _toggle_playstop(false)
      })

      this.listenTo(mEMU, "evt-emu-started", function() {
        _is_running = false
        _toggle_playstop(true)
      })

      this.listenTo(mEMU, "evt-emu-stopped", function() {
        mEMU.Start()
      })
    }
  });

  // singleton
  var _instance;
  return function getViewEmul() {
    return (_instance = (_instance || new ViewEmul()))
  }
});
