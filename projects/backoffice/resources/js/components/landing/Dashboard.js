"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = Dashboard;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _reactI18next = require("react-i18next");

function Dashboard() {
  var _useTranslation = (0, _reactI18next.useTranslation)("landing");

  var t = _useTranslation.t;

  return _react2["default"].createElement(
    "div",
    { className: "py-12 bg-gray-50" },
    _react2["default"].createElement(
      "div",
      { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" },
      _react2["default"].createElement(
        "div",
        { className: "lg:text-center" },
        _react2["default"].createElement(
          "h2",
          { className: "text-base text-primary-600 font-semibold tracking-wide uppercase" },
          t("dashboard.sectionLabel")
        ),
        _react2["default"].createElement(
          "p",
          { className: "mt-2 text-3xl leading-8 font-extrabold tracking-tight text-gray-900 sm:text-4xl" },
          t("dashboard.title")
        ),
        _react2["default"].createElement(
          "p",
          { className: "mt-4 max-w-2xl text-xl text-gray-500 lg:mx-auto" },
          t("dashboard.subtitle")
        )
      ),
      _react2["default"].createElement(
        "div",
        { className: "mt-10" },
        _react2["default"].createElement(
          "div",
          { className: "bg-white shadow-lg rounded-lg overflow-hidden p-6" },
          _react2["default"].createElement(
            "div",
            { className: "h-64 md:h-96 bg-gray-100 rounded-lg flex items-center justify-center text-gray-400" },
            _react2["default"].createElement(
              "div",
              { className: "text-center" },
              _react2["default"].createElement(
                "svg",
                {
                  className: "h-24 w-24 mx-auto opacity-25",
                  xmlns: "http://www.w3.org/2000/svg",
                  fill: "none",
                  viewBox: "0 0 24 24",
                  stroke: "currentColor"
                },
                _react2["default"].createElement("path", { strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: 1.5, d: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" })
              ),
              _react2["default"].createElement(
                "p",
                { className: "mt-4 text-lg font-medium text-gray-900" },
                t("dashboard.interactiveTitle")
              ),
              _react2["default"].createElement(
                "p",
                { className: "mt-2 text-sm text-gray-500" },
                t("dashboard.interactiveDesc")
              )
            )
          ),
          _react2["default"].createElement(
            "div",
            { className: "mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" },
            _react2["default"].createElement(
              "div",
              { className: "bg-primary-50 p-4 rounded-lg" },
              _react2["default"].createElement(
                "h4",
                { className: "font-medium text-primary-900" },
                t("dashboard.cards.propertyOverview")
              ),
              _react2["default"].createElement(
                "p",
                { className: "mt-1 text-sm text-gray-500" },
                t("dashboard.cards.propertyOverviewDesc")
              )
            ),
            _react2["default"].createElement(
              "div",
              { className: "bg-primary-50 p-4 rounded-lg" },
              _react2["default"].createElement(
                "h4",
                { className: "font-medium text-primary-900" },
                t("dashboard.cards.financialTracking")
              ),
              _react2["default"].createElement(
                "p",
                { className: "mt-1 text-sm text-gray-500" },
                t("dashboard.cards.financialTrackingDesc")
              )
            ),
            _react2["default"].createElement(
              "div",
              { className: "bg-primary-50 p-4 rounded-lg" },
              _react2["default"].createElement(
                "h4",
                { className: "font-medium text-primary-900" },
                t("dashboard.cards.tenantManagement")
              ),
              _react2["default"].createElement(
                "p",
                { className: "mt-1 text-sm text-gray-500" },
                t("dashboard.cards.tenantManagementDesc")
              )
            )
          )
        )
      )
    )
  );
}

module.exports = exports["default"];