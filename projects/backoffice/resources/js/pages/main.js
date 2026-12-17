"use strict";

Object.defineProperty(exports, "__esModule", {
    value: true
});
exports["default"] = Main;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

require("../lib/i18n");

// initialise i18next before any child renders

var _componentsUiToaster = require("../components/ui/toaster");

function Main(_ref) {
    var activeComponent = _ref.activeComponent;

    return _react2["default"].createElement(
        "div",
        null,
        activeComponent,
        _react2["default"].createElement(_componentsUiToaster.Toaster, null)
    );
}

module.exports = exports["default"];