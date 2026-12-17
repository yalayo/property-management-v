"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});

var _slicedToArray = (function () { function sliceIterator(arr, i) { var _arr = []; var _n = true; var _d = false; var _e = undefined; try { for (var _i = arr[Symbol.iterator](), _s; !(_n = (_s = _i.next()).done); _n = true) { _arr.push(_s.value); if (i && _arr.length === i) break; } } catch (err) { _d = true; _e = err; } finally { try { if (!_n && _i["return"]) _i["return"](); } finally { if (_d) throw _e; } } return _arr; } return function (arr, i) { if (Array.isArray(arr)) { return arr; } else if (Symbol.iterator in Object(arr)) { return sliceIterator(arr, i); } else { throw new TypeError("Invalid attempt to destructure non-iterable instance"); } }; })();

exports["default"] = FeaturesPricing;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _componentsLandingFeatures = require("../components/landing/Features");

var _componentsLandingFeatures2 = _interopRequireDefault(_componentsLandingFeatures);

var _componentsLandingServiceOptions = require("../components/landing/ServiceOptions");

var _componentsLandingServiceOptions2 = _interopRequireDefault(_componentsLandingServiceOptions);

var _componentsLandingFooter = require("../components/landing/Footer");

var _componentsLandingFooter2 = _interopRequireDefault(_componentsLandingFooter);

var _componentsUiButton = require("../components/ui/button");

var _lucideReact = require("lucide-react");

function FeaturesPricing(props) {
  var _useState = (0, _react.useState)(props.email || "");

  var _useState2 = _slicedToArray(_useState, 2);

  var userEmail = _useState2[0];
  var setUserEmail = _useState2[1];

  var onSignIn = props.onSignIn;
  var onSignUp = props.onSignUp;
  var onGoHome = props.onGoHome;
  var onSelectPlan = props.onSelectPlan;

  (0, _react.useEffect)(function () {
    var params = new URLSearchParams(window.location.search);
    var emailParam = params.get("email");
    if (emailParam) {
      setUserEmail(emailParam);
    }
  }, []);

  return _react2["default"].createElement(
    "div",
    { className: "min-h-screen bg-gradient-to-b from-white via-slate-50 to-white" },
    _react2["default"].createElement(
      "header",
      { className: "bg-white border-b border-slate-200 sticky top-0 z-10" },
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
                "PropManager"
              )
            )
          ),
          _react2["default"].createElement(
            "div",
            { className: "flex items-center gap-3" },
            onSignIn && _react2["default"].createElement(
              _componentsUiButton.Button,
              { variant: "outline", size: "sm", onClick: onSignIn },
              _react2["default"].createElement(_lucideReact.LogIn, { className: "mr-2 h-4 w-4" }),
              "Sign In"
            ),
            onSignUp && _react2["default"].createElement(
              _componentsUiButton.Button,
              { size: "sm", onClick: onSignUp },
              _react2["default"].createElement(_lucideReact.UserPlus, { className: "mr-2 h-4 w-4" }),
              "Create Account"
            )
          )
        )
      )
    ),
    _react2["default"].createElement(
      "main",
      null,
      userEmail && _react2["default"].createElement(
        "div",
        { className: "bg-gradient-to-r from-indigo-600 to-purple-600 text-white py-3" },
        _react2["default"].createElement(
          "div",
          { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-center gap-2" },
          _react2["default"].createElement(_lucideReact.CheckCircle2, { className: "h-5 w-5 flex-shrink-0" }),
          _react2["default"].createElement(
            "p",
            { className: "text-sm font-medium" },
            "You're on the waiting list! We'll notify",
            " ",
            _react2["default"].createElement(
              "span",
              { className: "font-bold" },
              userEmail
            ),
            " when your account is ready."
          )
        )
      ),
      _react2["default"].createElement(
        "div",
        { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12" },
        _react2["default"].createElement(
          "div",
          { className: "text-center mb-16" },
          _react2["default"].createElement(
            "h1",
            { className: "text-4xl font-bold tracking-tight text-slate-900 mb-4" },
            "Features & Pricing"
          ),
          _react2["default"].createElement(
            "p",
            { className: "text-xl text-slate-600 max-w-2xl mx-auto" },
            "Explore our comprehensive property management solutions and pricing options"
          )
        ),
        _react2["default"].createElement(_componentsLandingFeatures2["default"], null),
        _react2["default"].createElement(_componentsLandingServiceOptions2["default"], { onSelectPlan: onSelectPlan })
      ),
      (onSignIn || onSignUp) && _react2["default"].createElement(
        "div",
        { className: "bg-gradient-to-r from-indigo-600 to-purple-600 py-16" },
        _react2["default"].createElement(
          "div",
          { className: "max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center" },
          _react2["default"].createElement(
            "h2",
            { className: "text-3xl font-bold text-white mb-4" },
            "Ready to get started?"
          ),
          _react2["default"].createElement(
            "p",
            { className: "text-indigo-100 text-lg mb-8" },
            "Create your account today and start managing your properties efficiently."
          ),
          _react2["default"].createElement(
            "div",
            { className: "flex flex-col sm:flex-row gap-4 justify-center" },
            onSignUp && _react2["default"].createElement(
              _componentsUiButton.Button,
              {
                size: "lg",
                variant: "secondary",
                onClick: onSignUp,
                className: "font-semibold"
              },
              _react2["default"].createElement(_lucideReact.UserPlus, { className: "mr-2 h-5 w-5" }),
              "Create Free Account"
            ),
            onSignIn && _react2["default"].createElement(
              _componentsUiButton.Button,
              {
                size: "lg",
                onClick: onSignIn,
                className: "font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/30"
              },
              _react2["default"].createElement(_lucideReact.LogIn, { className: "mr-2 h-5 w-5" }),
              "Sign In"
            )
          )
        )
      )
    ),
    _react2["default"].createElement(_componentsLandingFooter2["default"], null)
  );
}

module.exports = exports["default"];
/* Header */ /* Welcome banner for users who joined the waiting list */ /* Bottom CTA */