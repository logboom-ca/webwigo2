/**
 * Copyright (C) 2019 Nicolas Bertin
 * Modifications Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * Modified by Michael Sweet:
 * - Added PlayAudio and StopAudio handlers wired to Wherigo audio events
 * - Added automatic browser autoplay-policy retry on next user interaction
 * - Added audio playback state tracking and evt-gui-audio-state notifications for Stop Audio controls
 * - Dispatched JS2LUA_ClickObject from ListScreen, rendered DetailScreen descriptions immediately on show, and hardened command rendering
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
  "lib/m_lua",
  "lib/m_wig",
  "lib/m_gps",
  "lib/m_scr",
  "lib/m_tpl",
], function(mLUA, mWIG, mGPS, mSCR, mTPL) {

  var _this = {}
  var _currentAudio = null
  var _isAudioPlaying = false
  var _currentAudioName = ""
  var _pendingAudioSrc = null
  var _pendingAudioId = null
  var _unlockBound = false

  //
  // utility routine to replace <br> by spaces in a string (for ellipsis)
  //
  function nobr(s) {
    return s.toString().replace(/<br>/gi, " ")
  }

  function ShowLuaMsg(typ, msg) {
    var data = {
      typ: typ,
      msg: msg
    }
    var gobj = {
      object: $(_.template(mTPL.luamsg)(data)),
      level : mSCR.LEVEL_ERR,
      update: null,
      onshow: null
    }
    mSCR.Show(gobj)
  }

  _this.ShowSplashScreen = function(gwx) {
    var meta = gwx.getCartMetaData()
    var data = {
      id       : "id-splashscreen",
      media    : meta.media       ,
      name     : meta.name        ,
      activity : meta.activity    ,
      version  : meta.version     ,
      author   : meta.author      ,
      company  : meta.company     ,
      desc     : meta.desc        ,
      locdesc  : meta.locdesc     ,
      locless  : meta.locless     ,
      location : meta.location
    }
    var gobj = {
      object: $(_.template(mTPL.splash)(data)),
      level : mSCR.LEVEL_INI,
      update: null,
      onshow: function() {

        mTPL.setimage(data)

        MainScreen()

        $("#id-splashscreen-play").click(function(event) {
          _this.trigger("evt-gui-play")
        })
      }
    }
    mSCR.Show(gobj)
  }

  _this.HideSplashScreen = function() {
    mSCR.Hide(mSCR.LEVEL_INI)
  }

  /**
    * Displays an InputBox.
    *
    * @public
    * @memberof module:mGUI#
    * @method   GetInput
    * @param    {string} txt     - message to display
    * @param    {number} media   - media identifier to display
    * @param    {string} type    - InputBox type (MultipleChoice or Text)
    * @param    {array } choices - list of choices
    */
  function GetInput(txt, media, type, choices) {
    var data = {
      id      : "id-getinput",
      media   : media        ,
      txt     : txt          ,
      type    : type         ,
      choices : choices
    }
    var gobj = {
      object: $(_.template(mTPL.inpbox)(data)),
      level : mSCR.LEVEL_TOP,
      update: null,
      onshow: function() {
        mTPL.setimage(data)

        if (type == "MultipleChoice") {
          for(var i = 0 ; i < choices.length ; i++) {
            $("#id-getinput-choice-"+(i+1)).click(function(event) {
              mSCR.Hide(gobj)
              mLUA.Call("JS2LUA_GetInput", $(this).html())
            })
          }
        } else {
          $("#id-getinput-submit").click(function(event) {
            var val = $("#id-getinput-value").val()
            mSCR.Hide(gobj)
            mLUA.Call("JS2LUA_GetInput", val)
          })
        }

        $("#id-getinput-back").click(function(event) {
          mSCR.Hide(gobj)
          mLUA.Call("JS2LUA_GetInput", "<cancelled>")
        })
      }
    }

    mSCR.Show(gobj)
  }

  /**
    * Displays a MessageBox.
    *
    * @public
    * @memberof module:mGUI#
    * @method   MessageBox
    * @param    {string} txt   - message to display
    * @param    {number} media - media identifier to display
    * @param    {string} btn1  - button1 text
    * @param    {string} btn2  - button2 text
    */
  function MessageBox(text, media, btn1, btn2) {
    var data = {
      id    : "id-messagebox",
      media : media          ,
      text  : text           ,
      btn1  : btn1           ,
      btn2  : btn2
    }
    var gobj = {
      object: $(_.template(mTPL.msgbox)(data)),
      level : mSCR.LEVEL_TOP,
      update: null,
      onshow: function() {
        mTPL.setimage(data)

        var buttons = [ btn1, btn2 ]
        for(var i = 0 ; i < buttons.length ; i++) {
          if (buttons[i]) {
            var button = i+1
            $("#id-messagebox-button-"+button).on("click", { id: button }, function(event) {
              mSCR.Hide(gobj);
              mLUA.Call("JS2LUA_MessageBox", "Button"+event.data.id)
            })
          }
        }
      }
    }
    mSCR.Show(gobj)
  }

  /**
    * Displays the specified screen. The list of screens is the following:
    *   MAINSCREEN      = 0
    *   LOCATIONSCREEN  = 1
    *   ITEMSCREEN      = 2
    *   INVENTORYSCREEN = 3
    *   TASKSCREEN      = 4
    *   DETAILSCREEN    = 5
    *
    * @public
    * @memberof module:mGUI#
    * @method   ShowScreen
    * @param    {number} idxScreen  - screen identifier (0..5)
    * @param    {number=} idxObject - object identifier (for DETAILSCREEN)
    */
  function ShowScreen(idxScreen, idxObject) {
    switch(idxScreen) {
      case MAINSCREEN     :
        mSCR.Clear(mSCR.LEVEL_3RD)
        mSCR.Clear(mSCR.LEVEL_2ND)
        break
      case LOCATIONSCREEN :
      case ITEMSCREEN     :
      case INVENTORYSCREEN:
      case TASKSCREEN     :
        mSCR.Clear(mSCR.LEVEL_3RD)
        ListScreen(idxScreen)
        break
      case DETAILSCREEN   :
        var detailScreens = [INVENTORYSCREEN, ITEMSCREEN, TASKSCREEN, LOCATIONSCREEN]
        var foundScreen = undefined
        var foundObjIdx = undefined
        for (var s = 0 ; s < detailScreens.length && foundScreen === undefined ; s++) {
          var scrIdx = detailScreens[s]
          var scrItems = _screens[scrIdx].items || []
          for (var i = 0 ; i < scrItems.length ; i++) {
            if (scrItems[i].idx == idxObject) {
              foundScreen = scrIdx
              foundObjIdx = scrItems[i].idx
              break
            }
          }
        }
        if (foundScreen !== undefined) {
          DetailScreen(foundScreen, foundObjIdx, false, false)
        } else {
          console.debug("ERROR: ShowScreen", idxScreen, idxObject, "= item not found!")
        }
        break
      default:
        console.debug("ERROR: ShowScreen", idxScreen, "UNKNOWN")
    }
  }

  var MAINSCREEN      = 0
  var LOCATIONSCREEN  = 1
  var ITEMSCREEN      = 2
  var INVENTORYSCREEN = 3
  var TASKSCREEN      = 4
  var DETAILSCREEN    = 5

  var _screens = [
    { name: undefined  , if0name: undefined              , items: undefined },
    { name: "Locations", if0name: "(Nowhere to go)"      , items: []        },
    { name: "You see"  , if0name: "(Nothing of interest)", items: []        },
    { name: "Inventory", if0name: "(No items)"           , items: []        },
    { name: "Tasks"    , if0name: "(No new tasks)"       , items: []        },
    { name: undefined  , if0name: undefined              , items: undefined }
  ]

  function MainScreen() {
    var gobj = {
      object: $(_.template(mTPL.main_0)({ id : "id-mainscreen"})),
      level : mSCR.LEVEL_1ST,
      update: function() {
        $("#id-mainscreen-items").empty()
        for(var i = LOCATIONSCREEN ; i <= TASKSCREEN ; i++) {
          var lst = function(v) {
            var r = []
            for(var i = 0 ; (i < v.items.length) ; i++) {
              if (! v.items[i].complete)
                r.push(v.items[i].name)
            }
            return r
          }
          var scr  = _screens[i]
          var data = {
            id      : "id-mainscreen-items-"+i,
            name    : scr.name                ,
            if0name : scr.if0name             ,
            items   : lst(scr)
          }
          $("#id-mainscreen-items").append(_.template(mTPL.main_i)(data))

          $("#"+data.id).on("click", { screenidx: i }, function(event) {
            if (_screens[event.data.screenidx].items.length > 0)
              ListScreen(event.data.screenidx)
          })
        }
      },
    }

    mSCR.Show(gobj)
  }

  function needrouting(screenidx) {
    return (screenidx == LOCATIONSCREEN)
  }

  //
  // @private
  // Generic function used to display the locations, you see, inventory or
  // tasks screens
  // @param   screenidx
  //
  function ListScreen(screenidx) {
    var gobj = {
      object: $(_.template(mTPL.list_0)({ id : "id-listscreen"})),
      level : mSCR.LEVEL_2ND,
      update: function() {
        var items = _screens[screenidx].items
        if (items.length > 0) {
          // remove all items
          $("#id-listscreen-items").empty()
          for(var i = 0 ; i < items.length ; i++) {
            var item = items[i]
            var data = {
              id          : "id-listscreen-items-"+i,
              name        : item.name               ,
              icon        : item.icon               ,
              desc        : nobr(item.description)  ,
              complete    : item.complete           ,
              needrouting : needrouting(screenidx)  ,
              distance    : item.distance           ,
              bearing     : item.bearing
            }
            $("#id-listscreen-items").append(_.template(mTPL.list_i)(data))
            mTPL.seticon(data)
            mTPL.setrouting(data, mTPL.routxs)
            $("#"+data.id).on("click", { objidx: item.idx }, function(event) {
              event.preventDefault()
              var clickedObjIdx = event.data.objidx
              mLUA.Call("JS2LUA_ClickObject", clickedObjIdx)
              if (__itembyobjidx(_screens[screenidx].items, clickedObjIdx) != undefined)
                DetailScreen(screenidx, clickedObjIdx, false, false)
            })
          }
        } else {
          mSCR.Hide(gobj)
        }
      },
      onshow: function() {
        $("#id-listscreen-back").on("click", function(event) {
          event.preventDefault()
          mSCR.Hide(gobj)
        })
      }
    }

    mSCR.Show(gobj)
  }

  function __itembyobjidx(items, objidx) {
    for(var i = 0 ; i < items.length ; i++) {
      if (items[i].idx === objidx)
        return items[i]
    }
    return undefined
  }

  //
  // @private
  // @desc Displays the details of an object
  // @param   screenidx locations, you see, inventory or tasks
  // @param   itemidx   item clicked
  // @param   cmdwith   indicates which screen to display:
  //    false: commands
  //    >0   : targets associated to the "use with" command
  // @param   cmdidx    command idx
  //
  function DetailScreen(screenidx, objidx, cmdwith, cmdidx) {
    function _back(gobj, screenidx, cmdwith) {
      mSCR.Hide(gobj)
      if (! cmdwith) {
        var scr = _screens[screenidx]
        if (scr.items.length > 0)
          ListScreen(screenidx)
      }
    }
    var item = __itembyobjidx(_screens[screenidx].items, objidx)
    var data = {
      id          : "id-detailscreen"                                         ,
      media       : (item != undefined) ? item.media : false                  ,
      name        : (item != undefined && item.name != null) ? item.name : "" ,
      desc        : (item != undefined && item.description != null) ? item.description : "",
      needrouting : needrouting(screenidx)                                    ,
      distance    : (item != undefined && item.distance != null) ? item.distance : 0,
      bearing     : (item != undefined && item.bearing != null) ? item.bearing : 0
    }

    var gobj = {
      object: $(_.template(mTPL.dtl__0)(data)),
      level : mSCR.LEVEL_3RD,
      update: function() {
        var item = __itembyobjidx(_screens[screenidx].items, objidx)
        if (item != undefined) {
          data.media    = item.media
          data.name     = (item.name != null) ? item.name : ""
          data.desc     = (item.description != null) ? item.description : ""
          data.distance = (item.distance != null) ? item.distance : 0
          data.bearing  = (item.bearing != null) ? item.bearing : 0

          mTPL.setimage(data)
          $("#"+data.id+"-name").html(data.name)
          $("#"+data.id+"-desc").html(data.desc)
          if (data.needrouting)
            mTPL.setrouting(data, mTPL.routxl)

          if (cmdwith) {
            DetailScreen_updateWithCmds(screenidx, objidx, cmdidx, gobj)
          } else {
            DetailScreen_updateCommands(screenidx, objidx, gobj)
          }
        } else {
          console.log("DetailScreen.update = item is undefined -> back")
          _back(gobj, screenidx, cmdwith)
        }
      },
      onshow: function() {
        mTPL.setimage(data)
        $("#"+data.id+"-name").html(data.name)
        $("#"+data.id+"-desc").html(data.desc)
        if (data.needrouting)
          mTPL.setrouting(data, mTPL.routxl)

        $("#id-detailscreen-ok").on("click", function(event) {
          event.preventDefault()
          _back(gobj, screenidx, cmdwith)
        })
      }
    }

    mSCR.Show(gobj)
  }

  function targetsAreVisible() {
    return (_screens[ITEMSCREEN].items.length > 0)
  }

  function targetIsVisible(idx) {
    var items
    items = _screens[ITEMSCREEN].items
    for(var i = 0 ; i < items.length ; i++) {
      if (items[i].idx == idx)
        return true
    }
    items = _screens[INVENTORYSCREEN].items
    for(var i = 0 ; i < items.length ; i++) {
      if (items[i].idx == idx)
        return true
    }
    return false
  }

  function DetailScreen_updateCommands(screenidx, objidx, obj) {
    $("#id-detailscreen-items").empty()
    var item = __itembyobjidx(_screens[screenidx].items, objidx)
    if (!item || !item.commands || item.commands.length === 0)
      return
    for(var i = 0 ; i < item.commands.length ; i++) {
      var cmd = item.commands[i]
      if (cmd && cmd.enabled !== false) {
        var data = {
          id      : "id-detailscreen-items-"+i,
          text    : cmd.text                  ,
          cmdwith : cmd.cmdwith               ,
          targets : targetsAreVisible()
        }
        $("#id-detailscreen-items").append(_.template(mTPL.dtl__i)(data))
        if (cmd.cmdwith) {
          if (targetsAreVisible()) {
            $("#"+data.id).on("click", { cmdidx: cmd.idx }, function(event) {
              event.preventDefault()
              mSCR.Hide(obj)
              DetailScreen(screenidx, objidx, true, event.data.cmdidx)
            })
          }
        } else {
          $("#"+data.id).on("click", { objidx: objidx, cmdidx: cmd.idx }, function(event) {
            event.preventDefault()
            mSCR.Hide(obj)
            ExecuteCommand(event.data.objidx, event.data.cmdidx, false)
          })
        }
      }
    }
  }

  function DetailScreen_updateWithCmds(screenidx, objidx, cmdidx, obj) {
    if (targetsAreVisible()) {
      $("#id-detailscreen-items").empty()
      var parentItem = __itembyobjidx(_screens[screenidx].items, objidx)
      var item = parentItem && parentItem.commands && parentItem.commands[cmdidx-1]
      if (!item || !item.targets) {
        mSCR.Hide(obj)
        return
      }
      for(var i = 0 ; i < item.targets.length ; i++) {
        var tgt = item.targets[i]
        if (item.withall || targetIsVisible(tgt.ref)) {
          var data = {
            id      : "id-detailscreen-items-"+i,
            text    : tgt.name                  ,
            cmdwith : false                     ,
            targets : true
          }
          $("#id-detailscreen-items").append(_.template(mTPL.dtl__i)(data))
          $("#"+data.id).on("click", { cmdidx: cmdidx, tgtidx: tgt.idx }, function(event) {
            event.preventDefault()
            mSCR.Hide(obj)
            ExecuteCommand(
              objidx, event.data.cmdidx, event.data.tgtidx
            )
          })
        }
      }
    } else {
      mSCR.Hide(obj)
    }
  }

  function ExecuteCommand(objidx, cmdidx, tgtidx) {
    mLUA.Call("JS2LUA_ExecuteCommand", objidx, cmdidx, tgtidx)
  }

  function _clearPendingAudio() {
    _pendingAudioSrc = null
    _pendingAudioId = null
  }

  function _setAudioState(playing, name) {
    var nextPlaying = !!playing
    var nextName = nextPlaying ? (name || "") : ""
    if (_isAudioPlaying === nextPlaying && _currentAudioName === nextName)
      return
    _isAudioPlaying = nextPlaying
    _currentAudioName = nextName
    _this.trigger("evt-gui-audio-state", {
      playing: _isAudioPlaying,
      name   : _currentAudioName
    })
  }

  function _bindAudioUnlock() {
    if (_unlockBound || typeof document === "undefined")
      return
    _unlockBound = true
    var unlockEvents = ["pointerdown", "touchstart", "click", "keydown"]
    var onGesture = function(evt) {
      if (_pendingAudioSrc) {
        var target = evt && evt.target
        if (target && typeof target.closest === "function" && target.closest("#id-tab-btn-stopaudio, #id-emul-stopaudio")) {
          return
        }
        var pendingSrc = _pendingAudioSrc
        var pendingId = _pendingAudioId
        _pendingAudioSrc = null
        _pendingAudioId = null
        _this.PlayAudio(pendingSrc, pendingId)
      }
    }
    for (var i = 0; i < unlockEvents.length; i++) {
      document.addEventListener(unlockEvents[i], onGesture, true)
    }
  }

  _this.isAudioPlaying = function() {
    return _isAudioPlaying
  }

  _this.StopAudio = function() {
    _clearPendingAudio()
    if (_currentAudio) {
      var prev = _currentAudio
      _currentAudio = null
      try {
        prev.pause()
        prev.currentTime = 0
      } catch (e) {
        // Ignore media reset errors
      }
    }
    _setAudioState(false, "")
  }

  _this.PlayAudio = function(src, id) {
    _this.StopAudio()
    if (!src || typeof Audio === "undefined")
      return
    _bindAudioUnlock()
    var mediaName = (id !== undefined && id !== null && typeof mWIG.getMediaName === "function")
      ? mWIG.getMediaName(id)
      : ""
    try {
      var audio = new Audio(src)
      _currentAudio = audio
      var onFinished = function() {
        if (_currentAudio === audio) {
          _currentAudio = null
          _setAudioState(false, "")
        }
      }
      if (typeof audio.addEventListener === "function") {
        audio.addEventListener("ended", onFinished)
        audio.addEventListener("error", onFinished)
      }
      _setAudioState(true, mediaName)
      var playPromise = audio.play()
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(function(err) {
          if (err && err.name === "NotAllowedError") {
            if (_currentAudio === audio) {
              _pendingAudioSrc = src
              _pendingAudioId = id
            }
            console.warn("Wherigo audio playback blocked by browser autoplay policy; will play on next interaction.")
          } else if (err && err.name !== "AbortError") {
            console.warn("Wherigo audio playback error:", err.message || err)
            onFinished()
          }
        })
      }
    } catch (e) {
      console.warn("Wherigo audio playback error:", e.message || e)
      _currentAudio = null
      _setAudioState(false, "")
    }
  }

  _this.Reset = function() {
    _this.StopAudio()
    for(var i = LOCATIONSCREEN ; i <= TASKSCREEN ; i++)
      _screens[i].items = []
    mSCR.Clear()
  }

  _this.Create = function(emudiv) {
    mSCR.Create(emudiv)

    //
    // This event is sent by the mLUA module when the Lua VM is crashed
    //
    _this.listenTo(mLUA, "evt-luavm-error", function(msg) {
      if (msg.match(/\[string "input"\]/) != null) {
        msg = msg.slice(msg.search(":")+1)
        msg = msg.slice(msg.search(":")+1)
      }
      ShowLuaMsg("error", msg)
    })

    _this.listenTo(mLUA, "evt-luavm-info", function(msg) {
      ShowLuaMsg("info", msg)
    })

    _this.listenTo(mWIG, "evt-wig-refresh-objects", function(obj) {
      _screens[LOCATIONSCREEN ].items = obj.zones
      _screens[ITEMSCREEN     ].items = obj.items
      _screens[INVENTORYSCREEN].items = obj.inven
      _screens[TASKSCREEN     ].items = obj.tasks

      mSCR.Update()
    })

    _this.listenTo(mWIG, "evt-wig-getinput", function(txt, media, type, choice1, choice2, choice3, choice4) {
      GetInput(txt, media, type, choice1, choice2, choice3, choice4)
    })

    _this.listenTo(mWIG, "evt-wig-messagebox", function(txt, media, btn1, btn2) {
      MessageBox(txt, media, btn1, btn2)
    })

    _this.listenTo(mWIG, "evt-wig-showscreen", function(idxScreen, idxObject) {
      ShowScreen(idxScreen, idxObject)
    })

    _this.listenTo(mWIG, "evt-wig-playaudio", function(src, id) {
      _this.PlayAudio(src, id)
    })

    _this.listenTo(mWIG, "evt-wig-stopsound", function() {
      _this.StopAudio()
    })
  }

  // extends module with Backbone Events
  _.extend(_this, Backbone.Events)
  return _this
});
