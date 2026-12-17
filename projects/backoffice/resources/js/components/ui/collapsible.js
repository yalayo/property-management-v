"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});

function _interopRequireWildcard(obj) { if (obj && obj.__esModule) { return obj; } else { var newObj = {}; if (obj != null) { for (var key in obj) { if (Object.prototype.hasOwnProperty.call(obj, key)) newObj[key] = obj[key]; } } newObj["default"] = obj; return newObj; } }

var _radixUiReactCollapsible = require("@radix-ui/react-collapsible");

var CollapsiblePrimitive = _interopRequireWildcard(_radixUiReactCollapsible);

var Collapsible = CollapsiblePrimitive.Root;

var CollapsibleTrigger = CollapsiblePrimitive.CollapsibleTrigger;

var CollapsibleContent = CollapsiblePrimitive.CollapsibleContent;

exports.Collapsible = Collapsible;
exports.CollapsibleTrigger = CollapsibleTrigger;
exports.CollapsibleContent = CollapsibleContent;