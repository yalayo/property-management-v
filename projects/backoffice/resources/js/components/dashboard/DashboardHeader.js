"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = DashboardHeader;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _lucideReact = require("lucide-react");

var _uiButton = require("../ui/button");

var _uiInput = require("../ui/input");

var _uiDropdownMenu = require("../ui/dropdown-menu");

function DashboardHeader() {
  return _react2["default"].createElement(
    "header",
    { className: "bg-white shadow-sm py-4 px-4 sm:px-6 lg:px-8" },
    _react2["default"].createElement(
      "div",
      { className: "flex items-center justify-between" },
      _react2["default"].createElement(
        "div",
        { className: "md:hidden" },
        _react2["default"].createElement(
          _uiButton.Button,
          { variant: "ghost", size: "icon" },
          _react2["default"].createElement(_lucideReact.Menu, { className: "h-6 w-6" }),
          _react2["default"].createElement(
            "span",
            { className: "sr-only" },
            "Open sidebar"
          )
        )
      ),
      _react2["default"].createElement(
        "div",
        { className: "flex-1 flex justify-center px-2 lg:ml-6 lg:justify-end" },
        _react2["default"].createElement(
          "div",
          { className: "max-w-lg w-full lg:max-w-xs" },
          _react2["default"].createElement(
            "label",
            { htmlFor: "search", className: "sr-only" },
            "Search"
          ),
          _react2["default"].createElement(
            "div",
            { className: "relative" },
            _react2["default"].createElement(
              "div",
              { className: "absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none" },
              _react2["default"].createElement(_lucideReact.Search, { className: "h-5 w-5 text-gray-400" })
            ),
            _react2["default"].createElement(_uiInput.Input, {
              id: "search",
              name: "search",
              className: "block w-full pl-10",
              placeholder: "Search for properties, tenants...",
              type: "search"
            })
          )
        )
      ),
      _react2["default"].createElement(
        "div",
        { className: "ml-4 flex items-center md:ml-6" },
        _react2["default"].createElement(
          _uiDropdownMenu.DropdownMenu,
          null,
          _react2["default"].createElement(
            _uiDropdownMenu.DropdownMenuTrigger,
            { asChild: true },
            _react2["default"].createElement(
              _uiButton.Button,
              { variant: "ghost", size: "icon", className: "relative" },
              _react2["default"].createElement(_lucideReact.Bell, { className: "h-6 w-6" }),
              _react2["default"].createElement(
                "span",
                { className: "sr-only" },
                "View notifications"
              ),
              _react2["default"].createElement("span", { className: "absolute top-0 right-0 block h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" })
            )
          ),
          _react2["default"].createElement(
            _uiDropdownMenu.DropdownMenuContent,
            { align: "end" },
            _react2["default"].createElement(
              _uiDropdownMenu.DropdownMenuItem,
              null,
              "No new notifications"
            )
          )
        ),
        _react2["default"].createElement(
          _uiDropdownMenu.DropdownMenu,
          null,
          _react2["default"].createElement(
            _uiDropdownMenu.DropdownMenuTrigger,
            { asChild: true },
            _react2["default"].createElement(
              _uiButton.Button,
              { variant: "ghost", size: "icon", className: "ml-3 relative" },
              _react2["default"].createElement(
                "span",
                { className: "sr-only" },
                "Open user menu"
              ),
              _react2["default"].createElement(
                "div",
                { className: "h-8 w-8 rounded-full bg-primary-600 flex items-center justify-center text-white font-medium" },
                "U"
              )
            )
          ),
          _react2["default"].createElement(
            _uiDropdownMenu.DropdownMenuContent,
            { align: "end" },
            _react2["default"].createElement(
              _uiDropdownMenu.DropdownMenuItem,
              null,
              "Your Profile"
            ),
            _react2["default"].createElement(
              _uiDropdownMenu.DropdownMenuItem,
              null,
              "Settings"
            ),
            _react2["default"].createElement(
              _uiDropdownMenu.DropdownMenuItem,
              null,
              "Sign out"
            )
          )
        )
      )
    )
  );
}

module.exports = exports["default"];
/* Profile dropdown */