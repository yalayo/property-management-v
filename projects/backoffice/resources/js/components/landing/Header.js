"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});

var _slicedToArray = (function () { function sliceIterator(arr, i) { var _arr = []; var _n = true; var _d = false; var _e = undefined; try { for (var _i = arr[Symbol.iterator](), _s; !(_n = (_s = _i.next()).done); _n = true) { _arr.push(_s.value); if (i && _arr.length === i) break; } } catch (err) { _d = true; _e = err; } finally { try { if (!_n && _i["return"]) _i["return"](); } finally { if (_d) throw _e; } } return _arr; } return function (arr, i) { if (Array.isArray(arr)) { return arr; } else if (Symbol.iterator in Object(arr)) { return sliceIterator(arr, i); } else { throw new TypeError("Invalid attempt to destructure non-iterable instance"); } }; })();

exports["default"] = Header;

var _react = require("react");

var _wouter = require("wouter");

var _lucideReact = require("lucide-react");

var _uiButton = require("../ui/button");

var _reactI18next = require("react-i18next");

function Header() {
  var _useState = (0, _react.useState)(false);

  var _useState2 = _slicedToArray(_useState, 2);

  var mobileMenuOpen = _useState2[0];
  var setMobileMenuOpen = _useState2[1];

  var _useTranslation = (0, _reactI18next.useTranslation)("landing");

  var t = _useTranslation.t;

  return React.createElement(
    "header",
    { className: "bg-white shadow-sm sticky top-0 z-50" },
    React.createElement(
      "div",
      { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" },
      React.createElement(
        "div",
        { className: "flex justify-between h-16" },
        React.createElement(
          "div",
          { className: "flex" },
          React.createElement(
            "div",
            { className: "flex-shrink-0 flex items-center" },
            React.createElement(
              "svg",
              { className: "h-8 w-8 text-primary-600", xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" },
              React.createElement("path", { d: "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" }),
              React.createElement("polyline", { points: "9 22 9 12 15 12 15 22" })
            ),
            React.createElement(
              "span",
              { className: "ml-2 text-xl font-semibold text-gray-800" },
              "PropManager"
            )
          )
        ),
        React.createElement(
          "nav",
          { className: "hidden md:ml-6 md:flex md:space-x-8" },
          React.createElement(
            "a",
            { href: "#features", className: "inline-flex items-center px-1 pt-1 border-b-2 border-transparent text-sm font-medium text-gray-500 hover:text-gray-700 hover:border-gray-300" },
            t("header.features")
          ),
          React.createElement(
            "a",
            { href: "#pricing", className: "inline-flex items-center px-1 pt-1 border-b-2 border-transparent text-sm font-medium text-gray-500 hover:text-gray-700 hover:border-gray-300" },
            t("header.pricing")
          ),
          React.createElement(
            "a",
            { href: "#testimonials", className: "inline-flex items-center px-1 pt-1 border-b-2 border-transparent text-sm font-medium text-gray-500 hover:text-gray-700 hover:border-gray-300" },
            t("header.testimonials")
          ),
          React.createElement(
            "a",
            { href: "#contact", className: "inline-flex items-center px-1 pt-1 border-b-2 border-transparent text-sm font-medium text-gray-500 hover:text-gray-700 hover:border-gray-300" },
            t("header.contact")
          )
        ),
        React.createElement(
          "div",
          { className: "flex items-center" },
          React.createElement(
            "a",
            { href: "#survey", className: "inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-primary-600 hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500" },
            t("header.startSurvey")
          )
        ),
        React.createElement(
          "div",
          { className: "md:hidden flex items-center" },
          React.createElement(
            _uiButton.Button,
            {
              variant: "ghost",
              size: "icon",
              onClick: function () {
                return setMobileMenuOpen(!mobileMenuOpen);
              },
              className: "inline-flex items-center justify-center p-2 rounded-md text-gray-400 hover:text-gray-500 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary-500",
              "aria-controls": "mobile-menu",
              "aria-expanded": mobileMenuOpen
            },
            React.createElement(
              "span",
              { className: "sr-only" },
              t("header.openMenu")
            ),
            mobileMenuOpen ? React.createElement(_lucideReact.X, { className: "h-6 w-6" }) : React.createElement(_lucideReact.Menu, { className: "h-6 w-6" })
          )
        )
      )
    ),
    mobileMenuOpen && React.createElement(
      "div",
      { className: "md:hidden", id: "mobile-menu" },
      React.createElement(
        "div",
        { className: "pt-2 pb-3 space-y-1" },
        React.createElement(
          "a",
          {
            href: "#features",
            className: "block pl-3 pr-4 py-2 border-l-4 border-transparent text-base font-medium text-gray-600 hover:bg-gray-50 hover:border-gray-300 hover:text-gray-800",
            onClick: function () {
              return setMobileMenuOpen(false);
            }
          },
          t("header.features")
        ),
        React.createElement(
          "a",
          {
            href: "#pricing",
            className: "block pl-3 pr-4 py-2 border-l-4 border-transparent text-base font-medium text-gray-600 hover:bg-gray-50 hover:border-gray-300 hover:text-gray-800",
            onClick: function () {
              return setMobileMenuOpen(false);
            }
          },
          t("header.pricing")
        ),
        React.createElement(
          "a",
          {
            href: "#testimonials",
            className: "block pl-3 pr-4 py-2 border-l-4 border-transparent text-base font-medium text-gray-600 hover:bg-gray-50 hover:border-gray-300 hover:text-gray-800",
            onClick: function () {
              return setMobileMenuOpen(false);
            }
          },
          t("header.testimonials")
        ),
        React.createElement(
          "a",
          {
            href: "#contact",
            className: "block pl-3 pr-4 py-2 border-l-4 border-transparent text-base font-medium text-gray-600 hover:bg-gray-50 hover:border-gray-300 hover:text-gray-800",
            onClick: function () {
              return setMobileMenuOpen(false);
            }
          },
          t("header.contact")
        ),
        React.createElement(
          "a",
          {
            href: "#survey",
            className: "block pl-3 pr-4 py-2 border-l-4 border-primary-500 text-base font-medium text-primary-700 bg-primary-50",
            onClick: function () {
              return setMobileMenuOpen(false);
            }
          },
          t("header.startSurvey")
        )
      )
    )
  );
}

module.exports = exports["default"];
/* Mobile menu button */ /* Mobile menu, show/hide based on menu state */