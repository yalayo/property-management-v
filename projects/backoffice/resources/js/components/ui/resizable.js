"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});

var _extends = Object.assign || function (target) { for (var i = 1; i < arguments.length; i++) { var source = arguments[i]; for (var key in source) { if (Object.prototype.hasOwnProperty.call(source, key)) { target[key] = source[key]; } } } return target; };

function _interopRequireWildcard(obj) { if (obj && obj.__esModule) { return obj; } else { var newObj = {}; if (obj != null) { for (var key in obj) { if (Object.prototype.hasOwnProperty.call(obj, key)) newObj[key] = obj[key]; } } newObj["default"] = obj; return newObj; } }

function _objectWithoutProperties(obj, keys) { var target = {}; for (var i in obj) { if (keys.indexOf(i) >= 0) continue; if (!Object.prototype.hasOwnProperty.call(obj, i)) continue; target[i] = obj[i]; } return target; }

var _lucideReact = require("lucide-react");

var _reactResizablePanels = require("react-resizable-panels");

var ResizablePrimitive = _interopRequireWildcard(_reactResizablePanels);

var _libUtils = require("../../lib/utils");

var ResizablePanelGroup = function ResizablePanelGroup(_ref) {
  var className = _ref.className;

  var props = _objectWithoutProperties(_ref, ["className"]);

  return React.createElement(ResizablePrimitive.PanelGroup, _extends({
    className: (0, _libUtils.cn)("flex h-full w-full data-[panel-group-direction=vertical]:flex-col", className)
  }, props));
};

var ResizablePanel = ResizablePrimitive.Panel;

var ResizableHandle = function ResizableHandle(_ref2) {
  var withHandle = _ref2.withHandle;
  var className = _ref2.className;

  var props = _objectWithoutProperties(_ref2, ["withHandle", "className"]);

  return (function () {
    return React.createElement(
      ResizablePrimitive.PanelResizeHandle,
      _extends({
        className: (0, _libUtils.cn)("relative flex w-px items-center justify-center bg-border after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 data-[panel-group-direction=vertical]:h-px data-[panel-group-direction=vertical]:w-full data-[panel-group-direction=vertical]:after:left-0 data-[panel-group-direction=vertical]:after:h-1 data-[panel-group-direction=vertical]:after:w-full data-[panel-group-direction=vertical]:after:-translate-y-1/2 data-[panel-group-direction=vertical]:after:translate-x-0 [&[data-panel-group-direction=vertical]>div]:rotate-90", className)
      }, props),
      withHandle && React.createElement(
        "div",
        { className: "z-10 flex h-4 w-3 items-center justify-center rounded-sm border bg-border" },
        React.createElement(_lucideReact.GripVertical, { className: "h-2.5 w-2.5" })
      )
    );
  })();
};

exports.ResizablePanelGroup = ResizablePanelGroup;
exports.ResizablePanel = ResizablePanel;
exports.ResizableHandle = ResizableHandle;