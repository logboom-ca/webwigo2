/**
 * Copyright (C) 2019 Nicolas Bertin
 * Modifications Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * Modified by Michael Sweet:
 * - Added full-window drag-and-drop cartridge loading overlay and file validation
 * - Added .gwz.zip file extension support alongside .gwc, .gwz, and .lua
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
  "text!app/tpl/load.html",
  "lib/m_rdr",
  "lib/m_url",
  "app/app0"
], function(T, mRDR, mURL, App) {

  var _handle = undefined
  var _params = undefined

  function isURI() {
    return (typeof _handle == "string")
  }

  function _hasFiles(event) {
    var oe = event.originalEvent || event
    var dt = oe && oe.dataTransfer
    if (!dt || !dt.types)
      return false
    if (typeof dt.types.indexOf === "function")
      return dt.types.indexOf("Files") !== -1
    if (typeof dt.types.contains === "function")
      return dt.types.contains("Files")
    for (var i = 0 ; i < dt.types.length ; i++) {
      if (dt.types[i] === "Files")
        return true
    }
    return false
  }

  var ViewLoad = Backbone.View.extend({
    el        : $("#id-tab-load-toaster"),
    template  : _.template(T),
    initialize: function() {
      this.render()
      var that = this
      $("#id-load-loc-inp").on("change", function() {
        that._load()
      })
      this._initDragAndDrop()

      // fullpage plugin event: section leave
      this.listenTo(App, "evt-app-on-section-leave", function(srcidx, dstidx, direction) {
        this.hide()
      })

      // cartridge reader event: loaded
      this.listenTo(mRDR, "evt-gwx-loaded", function(gwx) {
        var that = this
        _.delay(function() {
          that.hide()
        }, (isURI() ? 3000 : 0))
      })
    },
    render: function() {
      this.$el.html(this.template())
      return this
    },
    load: function(uri) {
      if (uri) {
        _params = mURL.parse(uri)
        this.show(true)
        if (_params.error) {
          $("#id-load-err-msg").html(_params.error)
          $("#id-load-err"    ).show()
        } else {
          _handle = uri
          var that = this
          _.delay(function() {
            that._read()
          }, 1000)
        }
      }
    },
    reload: function() {
      this._read()
    },
    toggle: function() {
      if (this.$el.is(":visible"))
        this.hide()
      else
        this.show(false)
    },
    show: function(remote) {
      $("#id-load-err").hide()
      if (remote) {
        $("#id-load-msg").html("Loading cartridge from online provider")
        $("#id-load-rem").show()
        $("#id-load-loc").hide()

        if (_params.cart_provider_name == undefined)
          _params.cart_provider_name = "server"

        if (_params.cart_name == undefined)
          _params.cart_name = "cartridge"

        $("#id-load-rem-src").html(_params.cart_provider_name)
        $("#id-load-rem-nam").html(_params.cart_name)
        $("#id-load-rem-typ").html(_params.cart_type)
      } else {
        $("#id-load-msg").html("Load cartridge from your computer")
        $("#id-load-rem").hide()
        $("#id-load-loc").show()
      }
      this.$el.show("slide", { direction: "up" }, 500)
    },
    hide: function() {
      this.$el.hide("slide", { direction: "up" }, 500)
    },
    _read: function() {
      if (_handle != undefined) {
        var that = this
        mRDR.read(
          _handle,
          // onProgress
          function(val, max) {
            $("#id-load-inf-rcv").html(val)
            //if (max >= val) {
            //  $("#id-load-rem").show()
            //  $("#id-load-rem-bar").css("width", ((val * 100)/max)+"%")
            //}
          },
          // onStatus
          function(msg) {
            var $id = $("#id-load-inf-msg")
            var sep = ""
            if ($id.html())
              sep = ", "
            $id.append(sep+msg)
            $("#id-load-inf").show()
          },
          // onError
          function(msg) {
            if (isURI()) {
              $("#id-load-rem").hide()
              $("#id-load-inf").hide()
            //  $("#id-load-loc-nam").html(_handle)
            //  $("#id-load-loc"    ).show()
            }
            _handle = undefined
            if (!that.$el.is(":visible"))
              that.show(false)
            $("#id-load-err-msg").text(msg)
            $("#id-load-err"    ).show()
          }
        )
      }
    },
    _isSupportedFile: function(file) {
      return !!(file && file.name && /\.(gwc|gwz(\.zip)?|lua)$/i.test(file.name))
    },
    _loadFile: function(file) {
      if (!file)
        return
      $("#id-load-err").hide()
      if (!this._isSupportedFile(file)) {
        _handle = undefined
        if (!this.$el.is(":visible"))
          this.show(false)
        $("#id-load-loc-nam").text(file.name || "")
        $("#id-load-err-msg").text(
          'Unsupported file "' + (file.name || "unknown") + '". Please select or drop a .gwc, .gwz, .gwz.zip, or .lua cartridge file.'
        )
        $("#id-load-err").show()
        return
      }
      _handle = file
      $("#id-load-loc-nam").text(file.name)
      this._read()
    },
    _load: function() {
      var inputfile = $("#id-load-loc-inp")
      var file = inputfile[0].files[0]
      inputfile.replaceWith(inputfile = inputfile.clone(true))
      this._loadFile(file)
    },
    _initDragAndDrop: function() {
      var that = this
      var dragDepth = 0

      if ($("#id-drop-overlay").length === 0) {
        $("body").append(
          '<div id="id-drop-overlay" aria-hidden="true">' +
            '<div class="drop-overlay-card">' +
              '<i class="fa fa-cloud-upload drop-overlay-icon"></i>' +
              '<p class="drop-overlay-title">Drop Wherigo cartridge to load</p>' +
              '<p class="drop-overlay-hint">Supports .gwc, .gwz, .gwz.zip, and .lua files</p>' +
            '</div>' +
          '</div>'
        )
      }

      var $overlay = $("#id-drop-overlay")
      var showOverlay = function() {
        $overlay.addClass("is-visible")
      }
      var hideOverlay = function() {
        dragDepth = 0
        $overlay.removeClass("is-visible")
      }

      $(window).on("dragenter.webwigoDnd", function(e) {
        if (!_hasFiles(e))
          return
        e.preventDefault()
        dragDepth++
        showOverlay()
      })

      $(window).on("dragover.webwigoDnd", function(e) {
        if (!_hasFiles(e))
          return
        e.preventDefault()
        var oe = e.originalEvent || e
        if (oe.dataTransfer)
          oe.dataTransfer.dropEffect = "copy"
        showOverlay()
      })

      $(window).on("dragleave.webwigoDnd", function(e) {
        if (dragDepth <= 0)
          return
        dragDepth = Math.max(0, dragDepth - 1)
        var oe = e.originalEvent || e
        if (dragDepth === 0 || (oe.clientX <= 0 && oe.clientY <= 0))
          hideOverlay()
      })

      $(window).on("drop.webwigoDnd", function(e) {
        var oe = e.originalEvent || e
        var hasFiles = _hasFiles(e)
        hideOverlay()
        if (!hasFiles)
          return
        e.preventDefault()
        e.stopPropagation()
        var files = oe.dataTransfer && oe.dataTransfer.files
        if (files && files.length > 0)
          that._loadFile(files[0])
      })

      $(window).on("dragend.webwigoDnd blur.webwigoDnd", function() {
        hideOverlay()
      })
    }
  });

  // singleton
  var _instance;
  return function getViewLoad() {
    return (_instance = (_instance || new ViewLoad()))
  }
});
