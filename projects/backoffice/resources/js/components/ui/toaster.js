"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});

var _extends = Object.assign || function (target) { for (var i = 1; i < arguments.length; i++) { var source = arguments[i]; for (var key in source) { if (Object.prototype.hasOwnProperty.call(source, key)) { target[key] = source[key]; } } } return target; };

exports.Toaster = Toaster;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

function _objectWithoutProperties(obj, keys) { var target = {}; for (var i in obj) { if (keys.indexOf(i) >= 0) continue; if (!Object.prototype.hasOwnProperty.call(obj, i)) continue; target[i] = obj[i]; } return target; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _uiToast = require("../ui/toast");

var _hooksUseToast = require("../../hooks/use-toast");

function Toaster() {
  var _useToast = (0, _hooksUseToast.useToast)();

  var toasts = _useToast.toasts;

  return _react2["default"].createElement(
    _uiToast.ToastProvider,
    null,
    toasts.map(function (_ref) {
      var id = _ref.id;
      var title = _ref.title;
      var description = _ref.description;
      var action = _ref.action;

      var props = _objectWithoutProperties(_ref, ["id", "title", "description", "action"]);

      return _react2["default"].createElement(
        _uiToast.Toast,
        _extends({ key: id }, props),
        _react2["default"].createElement(
          "div",
          { className: "grid gap-1" },
          title && _react2["default"].createElement(
            _uiToast.ToastTitle,
            null,
            title
          ),
          description && _react2["default"].createElement(
            _uiToast.ToastDescription,
            null,
            description
          )
        ),
        action,
        _react2["default"].createElement(_uiToast.ToastClose, null)
      );
    }),
    _react2["default"].createElement(_uiToast.ToastViewport, null)
  );
}