"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});

var _slicedToArray = (function () { function sliceIterator(arr, i) { var _arr = []; var _n = true; var _d = false; var _e = undefined; try { for (var _i = arr[Symbol.iterator](), _s; !(_n = (_s = _i.next()).done); _n = true) { _arr.push(_s.value); if (i && _arr.length === i) break; } } catch (err) { _d = true; _e = err; } finally { try { if (!_n && _i["return"]) _i["return"](); } finally { if (_d) throw _e; } } return _arr; } return function (arr, i) { if (Array.isArray(arr)) { return arr; } else if (Symbol.iterator in Object(arr)) { return sliceIterator(arr, i); } else { throw new TypeError("Invalid attempt to destructure non-iterable instance"); } }; })();

exports.ProtectedRoute = ProtectedRoute;

var _hooksUseAuth = require("../../hooks/use-auth");

var _lucideReact = require("lucide-react");

var _wouter = require("wouter");

function ProtectedRoute(_ref) {
  var path = _ref.path;
  var Component = _ref.component;
  return (function () {
    var _useAuth = (0, _hooksUseAuth.useAuth)();

    var user = _useAuth.user;
    var isLoading = _useAuth.isLoading;

    var _useLocation = (0, _wouter.useLocation)();

    var _useLocation2 = _slicedToArray(_useLocation, 1);

    var location = _useLocation2[0];

    if (isLoading) {
      return React.createElement(
        _wouter.Route,
        { path: path },
        React.createElement(
          "div",
          { className: "flex items-center justify-center min-h-screen" },
          React.createElement(_lucideReact.Loader2, { className: "h-8 w-8 animate-spin text-border" })
        )
      );
    }

    // Create the component renderer that will handle redirects
    var ProtectedComponent = function ProtectedComponent(props) {
      if (!user) {
        return React.createElement(_wouter.Redirect, { to: "/login" });
      }

      // If the user's password change is required, redirect to the change-password page
      // But allow access to the change-password page itself to avoid redirect loops
      if (user.passwordChangeRequired && path !== "/change-password") {
        return React.createElement(_wouter.Redirect, { to: "/change-password" });
      }

      return React.createElement(Component, props);
    };

    // Return the route with the protected component
    return React.createElement(_wouter.Route, { path: path, component: ProtectedComponent });
  })();
}