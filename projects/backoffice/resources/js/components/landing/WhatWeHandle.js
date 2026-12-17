"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = WhatWeHandle;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _reactI18next = require("react-i18next");

var _lucideReact = require("lucide-react");

var ITEMS = [{ key: "tenants", Icon: _lucideReact.Users, color: "bg-blue-50 text-blue-600" }, { key: "payments", Icon: _lucideReact.CreditCard, color: "bg-emerald-50 text-emerald-600" }, { key: "comms", Icon: _lucideReact.MessageSquare, color: "bg-purple-50 text-purple-600" }, { key: "reports", Icon: _lucideReact.BarChart3, color: "bg-amber-50 text-amber-600" }, { key: "compliance", Icon: _lucideReact.ShieldCheck, color: "bg-rose-50 text-rose-600" }];

function WhatWeHandle() {
  var _useTranslation = (0, _reactI18next.useTranslation)("landing");

  var t = _useTranslation.t;

  return _react2["default"].createElement(
    "section",
    { "data-section": "what-we-handle", className: "py-16 sm:py-20 bg-white" },
    _react2["default"].createElement(
      "div",
      { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" },
      _react2["default"].createElement(
        "div",
        { className: "text-center mb-10 sm:mb-14" },
        _react2["default"].createElement(
          "span",
          { className: "text-sm font-semibold uppercase tracking-widest text-primary" },
          t("whatWeHandle.sectionLabel")
        ),
        _react2["default"].createElement(
          "h2",
          { className: "mt-3 text-3xl sm:text-4xl font-extrabold text-slate-900" },
          t("whatWeHandle.title")
        ),
        _react2["default"].createElement(
          "p",
          { className: "mt-4 text-lg text-slate-500 max-w-2xl mx-auto" },
          t("whatWeHandle.subtitle")
        )
      ),
      _react2["default"].createElement(
        "div",
        { className: "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-5 sm:gap-6" },
        ITEMS.map(function (_ref) {
          var key = _ref.key;
          var Icon = _ref.Icon;
          var color = _ref.color;
          return _react2["default"].createElement(
            "div",
            {
              key: key,
              className: "flex flex-col items-start p-6 rounded-2xl border border-slate-100 shadow-sm hover:shadow-md transition-shadow"
            },
            _react2["default"].createElement(
              "div",
              { className: "p-3 rounded-xl " + color + " mb-4" },
              _react2["default"].createElement(Icon, { className: "h-6 w-6" })
            ),
            _react2["default"].createElement(
              "h3",
              { className: "font-semibold text-slate-900 mb-2" },
              t("whatWeHandle.items." + key + ".title")
            ),
            _react2["default"].createElement(
              "p",
              { className: "text-sm text-slate-500 leading-relaxed" },
              t("whatWeHandle.items." + key + ".desc")
            )
          );
        })
      )
    )
  );
}

module.exports = exports["default"];