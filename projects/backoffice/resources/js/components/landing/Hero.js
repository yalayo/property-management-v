"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = Hero;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _wouter = require("wouter");

var _uiButton = require("../ui/button");

var _reactI18next = require("react-i18next");

var _lucideReact = require("lucide-react");

function Hero() {
  var _useTranslation = (0, _reactI18next.useTranslation)("landing");

  var t = _useTranslation.t;

  return _react2["default"].createElement(
    "div",
    { className: "relative overflow-hidden bg-gradient-to-br from-indigo-50 via-white to-purple-50" },
    _react2["default"].createElement(
      "div",
      { className: "max-w-7xl mx-auto px-4 py-12 sm:px-6 lg:py-16" },
      _react2["default"].createElement(
        "div",
        { className: "lg:grid lg:grid-cols-12 lg:gap-8" },
        _react2["default"].createElement(
          "div",
          { className: "sm:text-center md:max-w-2xl md:mx-auto lg:col-span-6 lg:text-left" },
          _react2["default"].createElement(
            "h1",
            { className: "text-4xl tracking-tight font-extrabold sm:text-5xl md:text-6xl lg:mt-6" },
            _react2["default"].createElement(
              "span",
              { className: "block text-gray-900" },
              t("hero.headline1")
            ),
            ' ',
            _react2["default"].createElement(
              "span",
              { className: "block bg-clip-text text-transparent bg-gradient-to-r from-purple-600 to-blue-500" },
              t("hero.headline2")
            )
          ),
          _react2["default"].createElement(
            "p",
            { className: "mt-3 text-base text-gray-600 sm:mt-5 sm:text-lg sm:max-w-xl sm:mx-auto lg:mx-0 md:mt-5 md:text-xl" },
            t("hero.subtitle")
          ),
          _react2["default"].createElement(
            "div",
            { className: "mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2" },
            _react2["default"].createElement(
              "div",
              { className: "bg-white rounded-xl p-4 shadow-sm border border-gray-100 hover:shadow-md transition-shadow duration-200" },
              _react2["default"].createElement(
                "div",
                { className: "flex items-center space-x-3" },
                _react2["default"].createElement(
                  "div",
                  { className: "flex-shrink-0 h-12 w-12 flex items-center justify-center rounded-full bg-indigo-100" },
                  _react2["default"].createElement(_lucideReact.BarChart, { className: "h-6 w-6 text-indigo-600" })
                ),
                _react2["default"].createElement(
                  "div",
                  { className: "font-medium" },
                  t("hero.features.financialTracking")
                )
              )
            ),
            _react2["default"].createElement(
              "div",
              { className: "bg-white rounded-xl p-4 shadow-sm border border-gray-100 hover:shadow-md transition-shadow duration-200" },
              _react2["default"].createElement(
                "div",
                { className: "flex items-center space-x-3" },
                _react2["default"].createElement(
                  "div",
                  { className: "flex-shrink-0 h-12 w-12 flex items-center justify-center rounded-full bg-purple-100" },
                  _react2["default"].createElement(_lucideReact.Home, { className: "h-6 w-6 text-purple-600" })
                ),
                _react2["default"].createElement(
                  "div",
                  { className: "font-medium" },
                  t("hero.features.propertyManagement")
                )
              )
            ),
            _react2["default"].createElement(
              "div",
              { className: "bg-white rounded-xl p-4 shadow-sm border border-gray-100 hover:shadow-md transition-shadow duration-200" },
              _react2["default"].createElement(
                "div",
                { className: "flex items-center space-x-3" },
                _react2["default"].createElement(
                  "div",
                  { className: "flex-shrink-0 h-12 w-12 flex items-center justify-center rounded-full bg-blue-100" },
                  _react2["default"].createElement(_lucideReact.Clock, { className: "h-6 w-6 text-blue-600" })
                ),
                _react2["default"].createElement(
                  "div",
                  { className: "font-medium" },
                  t("hero.features.automatedReminders")
                )
              )
            ),
            _react2["default"].createElement(
              "div",
              { className: "bg-white rounded-xl p-4 shadow-sm border border-gray-100 hover:shadow-md transition-shadow duration-200" },
              _react2["default"].createElement(
                "div",
                { className: "flex items-center space-x-3" },
                _react2["default"].createElement(
                  "div",
                  { className: "flex-shrink-0 h-12 w-12 flex items-center justify-center rounded-full bg-cyan-100" },
                  _react2["default"].createElement(_lucideReact.Zap, { className: "h-6 w-6 text-cyan-600" })
                ),
                _react2["default"].createElement(
                  "div",
                  { className: "font-medium" },
                  t("hero.features.fastAI")
                )
              )
            )
          ),
          _react2["default"].createElement(
            "div",
            { className: "mt-8 flex flex-col sm:flex-row sm:space-x-4" },
            _react2["default"].createElement(
              "a",
              {
                href: "#survey",
                className: "group flex items-center justify-center px-6 py-3.5 border border-transparent text-base font-medium rounded-lg bg-gradient-to-r from-purple-600 to-blue-500 text-white hover:shadow-lg hover:from-purple-700 hover:to-blue-600 transition-all duration-200"
              },
              t("hero.takeSurvey"),
              _react2["default"].createElement(_lucideReact.ArrowRight, { className: "ml-2 h-5 w-5 group-hover:translate-x-1 transition-transform" })
            ),
            _react2["default"].createElement(
              "div",
              { className: "mt-3 sm:mt-0 flex space-x-4" },
              _react2["default"].createElement(
                _wouter.Link,
                {
                  to: "/onboarding",
                  className: "flex-1 flex items-center justify-center px-6 py-3.5 border border-indigo-200 text-base font-medium rounded-lg text-indigo-700 bg-white hover:bg-indigo-50 transition-colors duration-200"
                },
                t("hero.getStarted")
              ),
              _react2["default"].createElement(
                "a",
                {
                  href: "#pricing",
                  className: "flex-1 flex items-center justify-center px-6 py-3.5 text-base font-medium rounded-lg text-gray-700 bg-gray-100 hover:bg-gray-200 transition-colors duration-200"
                },
                t("hero.viewPricing")
              )
            )
          ),
          _react2["default"].createElement(
            "div",
            { className: "mt-6 sm:mt-8 flex items-center text-sm text-gray-500" },
            _react2["default"].createElement(_lucideReact.Star, { className: "h-4 w-4 text-yellow-500 mr-1", fill: "currentColor" }),
            _react2["default"].createElement(_lucideReact.Star, { className: "h-4 w-4 text-yellow-500 mr-1", fill: "currentColor" }),
            _react2["default"].createElement(_lucideReact.Star, { className: "h-4 w-4 text-yellow-500 mr-1", fill: "currentColor" }),
            _react2["default"].createElement(_lucideReact.Star, { className: "h-4 w-4 text-yellow-500 mr-1", fill: "currentColor" }),
            _react2["default"].createElement(_lucideReact.Star, { className: "h-4 w-4 text-yellow-500 mr-1", fill: "currentColor" }),
            _react2["default"].createElement(
              "span",
              { className: "ml-1" },
              t("hero.trusted")
            )
          )
        ),
        _react2["default"].createElement(
          "div",
          { className: "mt-12 relative sm:max-w-lg sm:mx-auto lg:mt-0 lg:max-w-none lg:mx-0 lg:col-span-6" },
          _react2["default"].createElement(
            "div",
            { className: "absolute top-0 left-1/2 transform -translate-x-1/2 -translate-y-8" },
            _react2["default"].createElement("div", { className: "w-72 h-72 bg-gradient-to-r from-purple-300/30 to-blue-300/30 rounded-full filter blur-3xl" })
          ),
          _react2["default"].createElement(
            "div",
            { className: "relative mx-auto w-full rounded-lg shadow-lg overflow-hidden" },
            _react2["default"].createElement(
              "div",
              { className: "aspect-w-16 aspect-h-9" },
              _react2["default"].createElement(
                "div",
                { className: "h-96 bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center p-8" },
                _react2["default"].createElement("div", { className: "absolute right-4 top-4 w-32 h-32 bg-white/10 rounded-full" }),
                _react2["default"].createElement("div", { className: "absolute left-16 bottom-16 w-48 h-48 bg-white/10 rounded-full" }),
                _react2["default"].createElement("div", { className: "absolute left-32 top-32 w-16 h-16 bg-white/10 rounded-lg transform rotate-45" }),
                _react2["default"].createElement(
                  "div",
                  { className: "relative z-10 text-white text-center" },
                  _react2["default"].createElement(
                    "div",
                    { className: "flex justify-center mb-6" },
                    _react2["default"].createElement(
                      "div",
                      { className: "h-20 w-20 rounded-full bg-white/20 flex items-center justify-center" },
                      _react2["default"].createElement(_lucideReact.Home, { className: "h-10 w-10 text-white" })
                    )
                  ),
                  _react2["default"].createElement(
                    "h3",
                    { className: "text-2xl font-bold mb-2" },
                    t("hero.modernTitle")
                  ),
                  _react2["default"].createElement(
                    "p",
                    { className: "text-white/80 max-w-md" },
                    t("hero.modernDesc")
                  )
                )
              )
            )
          ),
          _react2["default"].createElement(
            "div",
            { className: "absolute bottom-0 right-0" },
            _react2["default"].createElement("div", { className: "w-40 h-40 bg-gradient-to-r from-cyan-300/20 to-blue-300/20 rounded-full filter blur-2xl" })
          )
        )
      )
    )
  );
}

module.exports = exports["default"];
/* Modern abstract decorative elements */ /* Abstract geometric shapes */ /* Content */ /* Bottom decorative shapes */