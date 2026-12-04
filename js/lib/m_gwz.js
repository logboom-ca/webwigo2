/**
 * Copyright (C) 2019 Nicolas Bertin
 * Modifications Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * Modified by Michael Sweet:
 * - Added extension-based MIME type resolution for audio and image Blobs extracted from .gwz/.gwz.zip archives
 * - Added case-insensitive path/basename zip lookup fallback and macOS __MACOSX/._ metadata filtering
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
  "JSZip",
  "lib/m_src"
], function(JSZip, mSRC) {

  var _wURL = window.webkitURL || window.mozURL || window.URL

  var _MIME_BY_EXT = {
    mp3 : "audio/mpeg",
    wav : "audio/wav",
    ogg : "audio/ogg",
    m4a : "audio/mp4",
    aac : "audio/aac",
    jpg : "image/jpeg",
    jpeg: "image/jpeg",
    gif : "image/gif",
    bmp : "image/bmp",
    png : "image/png"
  }

  function _mimeFromFilename(filename) {
    if (!filename || typeof filename !== "string")
      return "image/png"
    var match = filename.match(/\.([a-z0-9]+)$/i)
    if (!match)
      return "image/png"
    var ext = match[1].toLowerCase()
    return _MIME_BY_EXT[ext] || "image/png"
  }

  function _basename(path) {
    var normalized = String(path).replace(/\\/g, "/")
    var idx = normalized.lastIndexOf("/")
    return idx === -1 ? normalized : normalized.slice(idx + 1)
  }

  function _isIgnoredZipEntry(name) {
    if (!name)
      return true
    var norm = String(name).replace(/\\/g, "/")
    return /(^|\/)__MACOSX\//i.test(norm) || /(^|\/)\._/.test(norm)
  }

  var mGWZ = mSRC.extend({

    _zip : null,

    init: function() {
      // empty
    },

    _read: function(blob, name, cb_onSuccess, cb_onError) {
      var that   = this
      var reader = new FileReader()

      reader.onload = function(evt) {
        var code = null
        try {
          that._zip = new JSZip(new Uint8Array(evt.target.result))
        } catch(e) {
          cb_onError("ERR_CARTRIDGE_UNZIP")
          return
        }
        $.each(that._zip.files, function(index, entry) {
          if (!entry.dir && !_isIgnoredZipEntry(entry.name) && that.isCode(entry.name))
            code = entry.asBinary()
        })
        if (code != null) {
          var cart = that._codeCartVariableName(code)
          if (cart != null) {
            that._code = that._codeCleanup(code)
            that._name = name
            cb_onSuccess(that)
          } else {
            cb_onError("ERR_CARTRIDGE_NAME_NOT_FOUND")
          }
        } else {
          cb_onError("ERR_LUA_SOURCE_NOT_FOUND")
        }
      }
      reader.onerror = function(evt) {
        cb_onError("ERR_UNKNOWN_ERROR("+evt.target.error.code+")")
      }
      reader.readAsArrayBuffer(blob)
    },

    canSeeCode: function() {
      return true
    },

    getMediaData: function(filename, cb_onSuccess) {
      var that = this
      if (!that._zip || !filename) {
        if (typeof cb_onSuccess === "function")
          cb_onSuccess("")
        return
      }

      var zobj = that._zip.file(filename)
      var matchedName = zobj ? zobj.name : null

      if (!zobj && that._zip.files) {
        var targetPath = String(filename).replace(/\\/g, "/").toLowerCase()
        var targetBase = _basename(filename).toLowerCase()
        var baseMatch  = null

        for (var key in that._zip.files) {
          if (!Object.prototype.hasOwnProperty.call(that._zip.files, key))
            continue
          var entry = that._zip.files[key]
          if (!entry || entry.dir)
            continue
          var entryName = entry.name || key
          if (_isIgnoredZipEntry(entryName))
            continue
          var normName  = String(entryName).replace(/\\/g, "/").toLowerCase()
          if (normName === targetPath) {
            zobj = entry
            matchedName = entryName
            break
          }
          if (!baseMatch && _basename(entryName).toLowerCase() === targetBase) {
            baseMatch = entry
          }
        }

        if (!zobj && baseMatch) {
          zobj = baseMatch
          matchedName = baseMatch.name
        }
      }

      if (zobj) {
        var tarr = zobj.asArrayBuffer()
        var blob = new Blob([tarr], { type: _mimeFromFilename(matchedName || filename) })
        if (typeof cb_onSuccess === "function")
          cb_onSuccess(_wURL.createObjectURL(blob))
      } else if (typeof cb_onSuccess === "function") {
        cb_onSuccess("")
      }
    },

    getMediasList: function() {
      var that = this
      var list = []
      $.each(that._zip.files, function(index, entry) {
        if (!entry.dir && !_isIgnoredZipEntry(entry.name) && (that.isCode(entry.name) || that.isImage(entry.name) || that.isSound(entry.name)))
          list.push(entry.name)
      })
      return list
    },

    canSeeMedias: function() {
      return true
    },

    canSeeHiddenZones: function() {
      return true
    },

    getCartType: function() {
      return this.TYPE_GWZ
    }
  })

  return mGWZ
});