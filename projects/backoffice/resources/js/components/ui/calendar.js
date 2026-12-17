"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});

var _extends = Object.assign || function (target) { for (var i = 1; i < arguments.length; i++) { var source = arguments[i]; for (var key in source) { if (Object.prototype.hasOwnProperty.call(source, key)) { target[key] = source[key]; } } } return target; };

function _interopRequireWildcard(obj) { if (obj && obj.__esModule) { return obj; } else { var newObj = {}; if (obj != null) { for (var key in obj) { if (Object.prototype.hasOwnProperty.call(obj, key)) newObj[key] = obj[key]; } } newObj["default"] = obj; return newObj; } }

function _objectWithoutProperties(obj, keys) { var target = {}; for (var i in obj) { if (keys.indexOf(i) >= 0) continue; if (!Object.prototype.hasOwnProperty.call(obj, i)) continue; target[i] = obj[i]; } return target; }

var _react = require("react");

var React = _interopRequireWildcard(_react);

var _lucideReact = require("lucide-react");

var _reactDayPicker = require("react-day-picker");

var _libUtils = require("../../lib/utils");

var _uiButton = require("../ui/button");

function Calendar(_ref) {
  var className = _ref.className;
  var classNames = _ref.classNames;
  var _ref$showOutsideDays = _ref.showOutsideDays;
  var showOutsideDays = _ref$showOutsideDays === undefined ? true : _ref$showOutsideDays;

  var props = _objectWithoutProperties(_ref, ["className", "classNames", "showOutsideDays"]);

  return React.createElement(_reactDayPicker.DayPicker, _extends({
    showOutsideDays: showOutsideDays,
    className: (0, _libUtils.cn)("p-3", className),
    classNames: _extends({
      months: "flex flex-col sm:flex-row space-y-4 sm:space-x-4 sm:space-y-0",
      month: "space-y-4",
      caption: "flex justify-center pt-1 relative items-center",
      caption_label: "text-sm font-medium",
      nav: "space-x-1 flex items-center",
      nav_button: (0, _libUtils.cn)((0, _uiButton.buttonVariants)({ variant: "outline" }), "h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100"),
      nav_button_previous: "absolute left-1",
      nav_button_next: "absolute right-1",
      table: "w-full border-collapse space-y-1",
      head_row: "flex",
      head_cell: "text-muted-foreground rounded-md w-9 font-normal text-[0.8rem]",
      row: "flex w-full mt-2",
      cell: "h-9 w-9 text-center text-sm p-0 relative [&:has([aria-selected].day-range-end)]:rounded-r-md [&:has([aria-selected].day-outside)]:bg-accent/50 [&:has([aria-selected])]:bg-accent first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md focus-within:relative focus-within:z-20",
      day: (0, _libUtils.cn)((0, _uiButton.buttonVariants)({ variant: "ghost" }), "h-9 w-9 p-0 font-normal aria-selected:opacity-100"),
      day_range_end: "day-range-end",
      day_selected: "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground",
      day_today: "bg-accent text-accent-foreground",
      day_outside: "day-outside text-muted-foreground opacity-50 aria-selected:bg-accent/50 aria-selected:text-muted-foreground aria-selected:opacity-30",
      day_disabled: "text-muted-foreground opacity-50",
      day_range_middle: "aria-selected:bg-accent aria-selected:text-accent-foreground",
      day_hidden: "invisible"
    }, classNames),
    components: {
      IconLeft: function IconLeft(_ref2) {
        var props = _objectWithoutProperties(_ref2, []);

        return React.createElement(_lucideReact.ChevronLeft, { className: "h-4 w-4" });
      },
      IconRight: function IconRight(_ref3) {
        var props = _objectWithoutProperties(_ref3, []);

        return React.createElement(_lucideReact.ChevronRight, { className: "h-4 w-4" });
      }
    }
  }, props));
}
Calendar.displayName = "Calendar";

exports.Calendar = Calendar;