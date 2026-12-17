"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = WaitingList;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _reactI18next = require("react-i18next");

var _componentsUiButton = require("../components/ui/button");

var _lucideReact = require("lucide-react");

var _componentsWaitingListWaitingListConfirmation = require("../components/waiting-list/WaitingListConfirmation");

var _componentsWaitingListWaitingListConfirmation2 = _interopRequireDefault(_componentsWaitingListWaitingListConfirmation);

function WaitingList(props) {
  var email = props.email || null;
  var onViewPricing = props.onViewPricing;
  var onGoHome = props.onGoHome;
  var onSelectPlan = props.onSelectPlan;

  var _useTranslation = (0, _reactI18next.useTranslation)("waitingList");

  var t = _useTranslation.t;

  var _useTranslation2 = (0, _reactI18next.useTranslation)("common");

  var tCommon = _useTranslation2.t;

  var _useTranslation3 = (0, _reactI18next.useTranslation)("footer");

  var tFooter = _useTranslation3.t;

  return _react2["default"].createElement(
    "div",
    { className: "min-h-screen bg-slate-50 flex flex-col" },
    _react2["default"].createElement(
      "header",
      { className: "bg-white border-b border-slate-200" },
      _react2["default"].createElement(
        "div",
        { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" },
        _react2["default"].createElement(
          "div",
          { className: "flex justify-between h-16" },
          _react2["default"].createElement(
            "div",
            { className: "flex" },
            _react2["default"].createElement(
              "div",
              { className: "flex items-center cursor-pointer", onClick: onGoHome },
              _react2["default"].createElement(
                "div",
                { className: "bg-primary/10 rounded-md p-1.5" },
                _react2["default"].createElement(_lucideReact.Home, { className: "h-6 w-6 text-primary" })
              ),
              _react2["default"].createElement(
                "span",
                { className: "ml-2 text-xl font-bold text-slate-800" },
                tCommon("appName")
              )
            )
          )
        )
      )
    ),
    _react2["default"].createElement(
      "main",
      { className: "flex-grow" },
      _react2["default"].createElement(
        "div",
        { className: "bg-gradient-to-b from-white to-slate-50" },
        _react2["default"].createElement(
          "div",
          { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20" },
          _react2["default"].createElement(
            "div",
            { className: "max-w-lg mx-auto" },
            _react2["default"].createElement(_componentsWaitingListWaitingListConfirmation2["default"], { email: email, onSelectPlan: onSelectPlan }),
            _react2["default"].createElement(
              "div",
              { className: "mt-10 space-y-6" },
              _react2["default"].createElement(
                "div",
                { className: "bg-white border border-slate-200 rounded-xl p-6 shadow-sm" },
                _react2["default"].createElement(
                  "h3",
                  { className: "text-lg font-bold text-slate-900 mb-3" },
                  t("readyToStart")
                ),
                _react2["default"].createElement(
                  "p",
                  { className: "text-slate-600 mb-4" },
                  t("chooseFrom")
                ),
                _react2["default"].createElement(
                  "div",
                  { className: "space-y-3" },
                  _react2["default"].createElement(
                    _componentsUiButton.Button,
                    { className: "w-full justify-between group", size: "lg", onClick: onViewPricing },
                    _react2["default"].createElement(
                      "div",
                      { className: "flex items-center" },
                      _react2["default"].createElement(_lucideReact.CreditCard, { className: "mr-2 h-4 w-4" }),
                      _react2["default"].createElement(
                        "span",
                        null,
                        t("viewPricing")
                      )
                    ),
                    _react2["default"].createElement(_lucideReact.ArrowRight, { className: "h-4 w-4 transition-transform group-hover:translate-x-1" })
                  ),
                  _react2["default"].createElement(
                    _componentsUiButton.Button,
                    { variant: "outline", className: "w-full justify-between group", size: "lg", onClick: onGoHome },
                    _react2["default"].createElement(
                      "div",
                      { className: "flex items-center" },
                      _react2["default"].createElement(_lucideReact.Home, { className: "mr-2 h-4 w-4" }),
                      _react2["default"].createElement(
                        "span",
                        null,
                        t("returnHome")
                      )
                    ),
                    _react2["default"].createElement(_lucideReact.ArrowRight, { className: "h-4 w-4 transition-transform group-hover:translate-x-1" })
                  )
                )
              )
            )
          )
        )
      )
    ),
    _react2["default"].createElement(
      "footer",
      { className: "bg-white border-t border-slate-200" },
      _react2["default"].createElement(
        "div",
        { className: "max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8" },
        _react2["default"].createElement(
          "p",
          { className: "text-center text-sm text-slate-500" },
          tFooter("copyright", { year: new Date().getFullYear() })
        )
      )
    )
  );
}

module.exports = exports["default"];
/* Modern header */ /* Main content with background pattern */ /* Call to action buttons */ /* Modern footer */