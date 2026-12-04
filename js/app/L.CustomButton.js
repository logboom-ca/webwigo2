/**
 * Copyright (C) 2019 Nicolas Bertin
 * Modifications Copyright (C) 2026 Michael Sweet (with AI-assisted code generation)
 *
 * Modified by Michael Sweet:
 * - Added toggleable active state API (setActive/isActive), activeTitle/activeClass options, and ARIA attributes
 * - Added click/scroll propagation guards and onRemove cleanup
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

(function() {

  L.Control.CustomButton = L.Control.extend({
    options: {
      position   : "topleft"                    ,
      title      : ""                           ,
      activeTitle: ""                           ,
      icon       : "fa fa-circle-o"             ,
      className  : ""                           ,
      activeClass: "leaflet-custombutton-active",
      active     : false                        ,
      callback   : undefined
    },

    onAdd: function(map) {
      var containerClass = 'leaflet-bar leaflet-control';
      if (this.options.className)
        containerClass += ' ' + this.options.className;

      var container = L.DomUtil.create('div', containerClass);

      this.link       = L.DomUtil.create('a', 'leaflet-bar-part', container);
      this.link.href  = '#';
      this.link.title = this.options.title;
      this.link.setAttribute('role', 'button');
      this.link.setAttribute('aria-label', this.options.title || '');

      L.DomUtil.create('i', this.options.icon, this.link);
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.disableScrollPropagation(container);
      L.DomEvent.on(this.link, 'click', this._click, this);

      this._active = false;
      this.setActive(!!this.options.active);

      return container;
    },

    onRemove: function() {
      if (this.link)
        L.DomEvent.off(this.link, 'click', this._click, this);
    },

    setActive: function(isActive) {
      this._active = !!isActive;
      if (!this.link)
        return this;

      var activeClass = this.options.activeClass || 'leaflet-custombutton-active';
      if (this._active) {
        L.DomUtil.addClass(this.link, activeClass);
        this.link.setAttribute('aria-pressed', 'true');
        if (this.options.activeTitle) {
          this.link.title = this.options.activeTitle;
          this.link.setAttribute('aria-label', this.options.activeTitle);
        }
      } else {
        L.DomUtil.removeClass(this.link, activeClass);
        this.link.setAttribute('aria-pressed', 'false');
        this.link.title = this.options.title || '';
        this.link.setAttribute('aria-label', this.options.title || '');
      }
      return this;
    },

    isActive: function() {
      return !!this._active;
    },

    _click: function(e) {
      L.DomEvent.stopPropagation(e);
      L.DomEvent.preventDefault (e);

      if (this.options.callback)
        this.options.callback(e, this);
    }
  });

  L.control.custombutton = function(options) {
    return new L.Control.CustomButton(options);
  };

})();
