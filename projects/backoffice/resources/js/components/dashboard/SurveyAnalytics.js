"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = SurveyAnalytics;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _uiCard = require("../ui/card");

var _recharts = require("recharts");

function SurveyAnalytics() {
  var analytics = [];

  if (analytics.length === 0) {
    return _react2["default"].createElement(
      _uiCard.Card,
      null,
      _react2["default"].createElement(
        _uiCard.CardHeader,
        null,
        _react2["default"].createElement(
          _uiCard.CardTitle,
          null,
          "Survey Results"
        )
      ),
      _react2["default"].createElement(
        _uiCard.CardContent,
        null,
        _react2["default"].createElement(
          "div",
          { className: "text-center py-8" },
          _react2["default"].createElement(
            "p",
            { className: "text-gray-500" },
            "No survey responses yet."
          )
        )
      )
    );
  }

  // Sort analytics by yes percentage (highest first)
  var sortedAnalytics = [].concat(analytics).sort(function (a, b) {
    return b.yesPercentage - a.yesPercentage;
  });

  // Prepare data for the pie chart (top 5 challenges)
  var topChallenges = sortedAnalytics.slice(0, 5);
  var pieChartData = topChallenges.map(function (item) {
    return {
      name: item.questionText,
      value: item.yesCount
    };
  });

  // Colors for pie chart
  var COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884D8'];

  return _react2["default"].createElement(
    _uiCard.Card,
    null,
    _react2["default"].createElement(
      _uiCard.CardHeader,
      null,
      _react2["default"].createElement(
        _uiCard.CardTitle,
        null,
        "Survey Results"
      )
    ),
    _react2["default"].createElement(
      _uiCard.CardContent,
      null,
      _react2["default"].createElement(
        "div",
        { className: "space-y-8" },
        _react2["default"].createElement(
          "div",
          null,
          _react2["default"].createElement(
            "h3",
            { className: "text-lg font-medium mb-4" },
            "Top Challenges Identified"
          ),
          _react2["default"].createElement(
            "div",
            { className: "h-80" },
            _react2["default"].createElement(
              _recharts.ResponsiveContainer,
              { width: "100%", height: "100%" },
              _react2["default"].createElement(
                _recharts.PieChart,
                null,
                _react2["default"].createElement(
                  _recharts.Pie,
                  {
                    data: pieChartData,
                    cx: "50%",
                    cy: "50%",
                    labelLine: false,
                    outerRadius: 80,
                    fill: "#8884d8",
                    dataKey: "value",
                    nameKey: "name",
                    label: function (_ref) {
                      var name = _ref.name;
                      var percent = _ref.percent;
                      return name + ": " + (percent * 100).toFixed(0) + "%";
                    }
                  },
                  pieChartData.map(function (entry, index) {
                    return _react2["default"].createElement(_recharts.Cell, { key: "cell-" + index, fill: COLORS[index % COLORS.length] });
                  })
                ),
                _react2["default"].createElement(_recharts.Tooltip, null),
                _react2["default"].createElement(_recharts.Legend, null)
              )
            )
          )
        ),
        _react2["default"].createElement(
          "div",
          null,
          _react2["default"].createElement(
            "h3",
            { className: "text-lg font-medium mb-4" },
            "All Survey Responses"
          ),
          _react2["default"].createElement(
            "div",
            { className: "h-96" },
            _react2["default"].createElement(
              _recharts.ResponsiveContainer,
              { width: "100%", height: "100%" },
              _react2["default"].createElement(
                _recharts.BarChart,
                {
                  data: analytics,
                  layout: "vertical",
                  margin: { top: 5, right: 30, left: 20, bottom: 5 }
                },
                _react2["default"].createElement(_recharts.CartesianGrid, { strokeDasharray: "3 3" }),
                _react2["default"].createElement(_recharts.XAxis, { type: "number", domain: [0, 100], unit: "%" }),
                _react2["default"].createElement(_recharts.YAxis, {
                  type: "category",
                  dataKey: "questionText",
                  width: 150,
                  tick: { fontSize: 12 }
                }),
                _react2["default"].createElement(_recharts.Tooltip, {
                  formatter: function (value) {
                    return [value + "%", 'Yes Responses'];
                  }
                }),
                _react2["default"].createElement(_recharts.Legend, null),
                _react2["default"].createElement(_recharts.Bar, { dataKey: "yesPercentage", name: "Yes %", fill: "#0ea5e9" })
              )
            )
          )
        ),
        _react2["default"].createElement(
          "div",
          { className: "mt-8" },
          _react2["default"].createElement(
            "h3",
            { className: "text-lg font-medium mb-4" },
            "Key Insights"
          ),
          _react2["default"].createElement(
            "div",
            { className: "bg-blue-50 p-4 rounded-md" },
            _react2["default"].createElement(
              "ul",
              { className: "list-disc list-inside space-y-2 text-blue-900" },
              topChallenges.map(function (challenge, index) {
                return _react2["default"].createElement(
                  "li",
                  { key: index },
                  _react2["default"].createElement(
                    "span",
                    { className: "font-medium" },
                    challenge.questionText,
                    ":"
                  ),
                  " ",
                  challenge.yesPercentage,
                  "% of respondents answered \"Yes\" (",
                  challenge.yesCount,
                  " out of ",
                  challenge.totalResponses,
                  ")"
                );
              })
            )
          )
        )
      )
    )
  );
}

module.exports = exports["default"];