"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = NotFound;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _reactI18next = require("react-i18next");

var _componentsUiCard = require("../components/ui/card");

var _lucideReact = require("lucide-react");

function NotFound() {
  var _useTranslation = (0, _reactI18next.useTranslation)("notFound");

  var t = _useTranslation.t;

  return _react2["default"].createElement(
    "div",
    { className: "min-h-screen w-full flex items-center justify-center bg-gray-50" },
    _react2["default"].createElement(
      _componentsUiCard.Card,
      { className: "w-full max-w-md mx-4" },
      _react2["default"].createElement(
        _componentsUiCard.CardContent,
        { className: "pt-6" },
        _react2["default"].createElement(
          "div",
          { className: "flex mb-4 gap-2" },
          _react2["default"].createElement(_lucideReact.AlertCircle, { className: "h-8 w-8 text-red-500" }),
          _react2["default"].createElement(
            "h1",
            { className: "text-2xl font-bold text-gray-900" },
            t("title")
          )
        ),
        _react2["default"].createElement(
          "p",
          { className: "mt-4 text-sm text-gray-600" },
          t("hint")
        )
      )
    )
  );
}

module.exports = exports["default"];