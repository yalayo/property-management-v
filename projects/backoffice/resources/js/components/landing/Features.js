"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = Features;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _reactI18next = require("react-i18next");

var _lucideReact = require("lucide-react");

function Features() {
  var _useTranslation = (0, _reactI18next.useTranslation)("landing");

  var t = _useTranslation.t;

  var features = [{
    key: "propertyManagement",
    icon: _lucideReact.Home
  }, {
    key: "financialTracking",
    icon: _lucideReact.CreditCard
  }, {
    key: "automatedComm",
    icon: _lucideReact.Calendar
  }, {
    key: "dataInsights",
    icon: _lucideReact.BarChart4
  }];

  return _react2["default"].createElement(
    "div",
    { id: "features", className: "py-12 bg-white" },
    _react2["default"].createElement(
      "div",
      { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" },
      _react2["default"].createElement(
        "div",
        { className: "lg:text-center" },
        _react2["default"].createElement(
          "h2",
          { className: "text-base text-primary-600 font-semibold tracking-wide uppercase" },
          t("features.sectionLabel")
        ),
        _react2["default"].createElement(
          "p",
          { className: "mt-2 text-3xl leading-8 font-extrabold tracking-tight text-gray-900 sm:text-4xl" },
          t("features.title")
        ),
        _react2["default"].createElement(
          "p",
          { className: "mt-4 max-w-2xl text-xl text-gray-500 lg:mx-auto" },
          t("features.subtitle")
        )
      ),
      _react2["default"].createElement(
        "div",
        { className: "mt-10" },
        _react2["default"].createElement(
          "dl",
          { className: "space-y-10 md:space-y-0 md:grid md:grid-cols-2 md:gap-x-8 md:gap-y-10" },
          features.map(function (feature) {
            return _react2["default"].createElement(
              "div",
              { key: feature.key, className: "relative" },
              _react2["default"].createElement(
                "dt",
                null,
                _react2["default"].createElement(
                  "div",
                  { className: "absolute flex items-center justify-center h-12 w-12 rounded-md bg-primary-500 text-white" },
                  _react2["default"].createElement(feature.icon, { className: "h-6 w-6", "aria-hidden": "true" })
                ),
                _react2["default"].createElement(
                  "p",
                  { className: "ml-16 text-lg leading-6 font-medium text-gray-900" },
                  t("features.items." + feature.key + ".name")
                )
              ),
              _react2["default"].createElement(
                "dd",
                { className: "mt-2 ml-16 text-base text-gray-500" },
                t("features.items." + feature.key + ".description")
              )
            );
          })
        )
      )
    )
  );
}

module.exports = exports["default"];