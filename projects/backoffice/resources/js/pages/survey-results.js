"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports["default"] = SurveyResults;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _wouter = require("wouter");

var _tanstackReactQuery = require("@tanstack/react-query");

var _componentsUiCard = require("../components/ui/card");

var _componentsUiButton = require("../components/ui/button");

var _lucideReact = require("lucide-react");

var _componentsDashboardSurveyAnalytics = require("../components/dashboard/SurveyAnalytics");

var _componentsDashboardSurveyAnalytics2 = _interopRequireDefault(_componentsDashboardSurveyAnalytics);

var _componentsUiDataTable = require("../components/ui/data-table");

var _componentsUiTabs = require("../components/ui/tabs");

var _libDate = require("../lib/date");

function SurveyResults() {
  // Fetch waiting list data

  var _useQuery = (0, _tanstackReactQuery.useQuery)({
    queryKey: ["/api/admin/waiting-list"],
    queryFn: function queryFn() {
      return fetch('/api/admin/waiting-list').then(function (res) {
        return res.json();
      });
    }
  });

  var waitingList = _useQuery.data;
  var waitingListLoading = _useQuery.isLoading;

  // Format date for display
  var formatDate = function formatDate(dateString) {
    var date = new Date(dateString);
    return (0, _libDate.formatDate)(date) + ' ' + date.toLocaleTimeString();
  };

  return React.createElement(
    "div",
    { className: "min-h-screen bg-gray-50" },
    React.createElement(
      "header",
      { className: "bg-white shadow-sm" },
      React.createElement(
        "div",
        { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" },
        React.createElement(
          "div",
          { className: "flex justify-between h-16 items-center" },
          React.createElement(
            "div",
            { className: "flex" },
            React.createElement(
              _wouter.Link,
              { href: "/" },
              React.createElement(
                "div",
                { className: "flex-shrink-0 flex items-center cursor-pointer" },
                React.createElement(
                  "svg",
                  { className: "h-8 w-8 text-primary-600", xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" },
                  React.createElement("path", { d: "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" }),
                  React.createElement("polyline", { points: "9 22 9 12 15 12 15 22" })
                ),
                React.createElement(
                  "span",
                  { className: "ml-2 text-xl font-semibold text-gray-800" },
                  "PropManager"
                )
              )
            )
          ),
          React.createElement(
            "div",
            null,
            React.createElement(
              _wouter.Link,
              { href: "/dashboard" },
              React.createElement(
                _componentsUiButton.Button,
                { variant: "outline" },
                "Back to Dashboard"
              )
            )
          )
        )
      )
    ),
    React.createElement(
      "main",
      { className: "py-6" },
      React.createElement(
        "div",
        { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" },
        React.createElement(
          "div",
          { className: "mb-6" },
          React.createElement(
            "h1",
            { className: "text-2xl font-bold text-gray-900" },
            "Survey Results & Waiting List"
          ),
          React.createElement(
            "p",
            { className: "mt-1 text-sm text-gray-600" },
            "View and analyze survey responses and manage your waiting list"
          )
        ),
        React.createElement(
          _componentsUiTabs.Tabs,
          { defaultValue: "analytics" },
          React.createElement(
            _componentsUiTabs.TabsList,
            { className: "mb-4" },
            React.createElement(
              _componentsUiTabs.TabsTrigger,
              { value: "analytics" },
              "Survey Analytics"
            ),
            React.createElement(
              _componentsUiTabs.TabsTrigger,
              { value: "waiting-list" },
              "Waiting List"
            )
          ),
          React.createElement(
            _componentsUiTabs.TabsContent,
            { value: "analytics" },
            React.createElement(_componentsDashboardSurveyAnalytics2["default"], null)
          ),
          React.createElement(
            _componentsUiTabs.TabsContent,
            { value: "waiting-list" },
            React.createElement(
              _componentsUiCard.Card,
              null,
              React.createElement(
                _componentsUiCard.CardHeader,
                null,
                React.createElement(
                  _componentsUiCard.CardTitle,
                  null,
                  "Waiting List"
                ),
                React.createElement(
                  _componentsUiCard.CardDescription,
                  null,
                  "People who have signed up for early access"
                )
              ),
              React.createElement(
                _componentsUiCard.CardContent,
                null,
                waitingListLoading ? React.createElement(
                  "div",
                  { className: "flex justify-center py-8" },
                  React.createElement("div", { className: "animate-spin w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full" })
                ) : waitingList && waitingList.length > 0 ? React.createElement(_componentsUiDataTable.DataTable, {
                  data: waitingList,
                  columns: [{
                    accessorKey: 'email',
                    header: 'Email'
                  }, {
                    accessorKey: 'fullName',
                    header: 'Full Name',
                    cell: function cell(item) {
                      return item.fullName || "-";
                    }
                  }, {
                    accessorKey: 'joinedAt',
                    header: 'Joined On',
                    cell: function cell(item) {
                      return formatDate(item.joinedAt);
                    }
                  }],
                  searchable: true,
                  sortable: true
                }) : React.createElement(
                  "div",
                  { className: "text-center py-8 text-gray-500" },
                  "No users in the waiting list yet."
                )
              )
            )
          )
        )
      )
    )
  );
}

module.exports = exports["default"];
/* Header */ /* Main content */