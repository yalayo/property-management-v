"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.DatePicker = DatePicker;

function _interopRequireWildcard(obj) { if (obj && obj.__esModule) { return obj; } else { var newObj = {}; if (obj != null) { for (var key in obj) { if (Object.prototype.hasOwnProperty.call(obj, key)) newObj[key] = obj[key]; } } newObj["default"] = obj; return newObj; } }

var _react = require("react");

var React = _interopRequireWildcard(_react);

var _lucideReact = require("lucide-react");

var _libUtils = require("../../lib/utils");

var _libDate = require("../../lib/date");

var _uiButton = require("../ui/button");

var _uiCalendar = require("../ui/calendar");

var _uiPopover = require("../ui/popover");

function DatePicker(_ref) {
  var selected = _ref.selected;
  var onSelect = _ref.onSelect;
  var disabled = _ref.disabled;
  var className = _ref.className;
  var _ref$placeholder = _ref.placeholder;
  var placeholder = _ref$placeholder === undefined ? "Select date" : _ref$placeholder;

  return React.createElement(
    _uiPopover.Popover,
    null,
    React.createElement(
      _uiPopover.PopoverTrigger,
      { asChild: true },
      React.createElement(
        _uiButton.Button,
        {
          variant: "outline",
          className: (0, _libUtils.cn)("w-full justify-start text-left font-normal", !selected && "text-muted-foreground", className)
        },
        React.createElement(_lucideReact.Calendar, { className: "mr-2 h-4 w-4" }),
        selected ? (0, _libDate.formatDate)(selected) : React.createElement(
          "span",
          null,
          placeholder
        )
      )
    ),
    React.createElement(
      _uiPopover.PopoverContent,
      { className: "w-auto p-0", align: "start" },
      React.createElement(_uiCalendar.Calendar, {
        mode: "single",
        selected: selected || undefined,
        onSelect: onSelect,
        disabled: disabled,
        initialFocus: true
      })
    )
  );
}