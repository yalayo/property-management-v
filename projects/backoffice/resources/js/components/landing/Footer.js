"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = Footer;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _reactI18next = require("react-i18next");

var _commonLanguageSwitcher = require("../common/LanguageSwitcher");

var _commonLanguageSwitcher2 = _interopRequireDefault(_commonLanguageSwitcher);

var _lucideReact = require("lucide-react");

function Footer() {
  var _useTranslation = (0, _reactI18next.useTranslation)("footer");

  var t = _useTranslation.t;

  var _useTranslation2 = (0, _reactI18next.useTranslation)("common");

  var tCommon = _useTranslation2.t;

  return _react2["default"].createElement(
    "footer",
    { className: "bg-slate-950 border-t border-white/5" },
    _react2["default"].createElement(
      "div",
      { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10" },
      _react2["default"].createElement(
        "div",
        { className: "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6" },
        _react2["default"].createElement(
          "div",
          { className: "flex items-center gap-2.5" },
          _react2["default"].createElement(
            "div",
            { className: "w-7 h-7 rounded-md bg-primary/80 flex items-center justify-center flex-shrink-0" },
            _react2["default"].createElement(_lucideReact.Home, { className: "h-3.5 w-3.5 text-white" })
          ),
          _react2["default"].createElement(
            "span",
            { className: "text-sm font-semibold text-slate-300 tracking-tight" },
            tCommon("appName")
          )
        ),
        _react2["default"].createElement(
          "nav",
          { className: "flex flex-wrap gap-x-6 gap-y-1" },
          [{ key: "about", href: "#" }, { key: "featuresPricing", href: "/features-pricing" }, { key: "faq", href: "#" }, { key: "contact", href: "#" }].map(function (_ref) {
            var key = _ref.key;
            var href = _ref.href;
            return _react2["default"].createElement(
              "a",
              {
                key: key,
                href: href,
                className: "text-sm text-slate-500 hover:text-slate-300 transition-colors"
              },
              t(key)
            );
          })
        ),
        _react2["default"].createElement(
          "div",
          { className: "flex items-center gap-4" },
          _react2["default"].createElement(_commonLanguageSwitcher2["default"], null)
        )
      ),
      _react2["default"].createElement(
        "div",
        { className: "mt-8 pt-6 border-t border-white/5" },
        _react2["default"].createElement(
          "p",
          { className: "text-xs text-slate-600 text-center" },
          t("copyright", { year: new Date().getFullYear() })
        )
      )
    )
  );
}

module.exports = exports["default"];
/* Brand */ /* Nav links */ /* Language + copyright */