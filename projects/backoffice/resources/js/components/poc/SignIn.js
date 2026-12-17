"use strict";

Object.defineProperty(exports, "__esModule", {
	value: true
});

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require('react');

var _react2 = _interopRequireDefault(_react);

var SignIn = function SignIn(props) {
	return _react2["default"].createElement(
		"div",
		{ "class": "flex min-h-full flex-col justify-center px-6 py-12 lg:px-8" },
		_react2["default"].createElement(
			"div",
			{ "class": "sm:mx-auto sm:w-full sm:max-w-sm" },
			_react2["default"].createElement(
				"h2",
				{ "class": "mt-10 text-center text-2xl font-bold leading-9 tracking-tight text-gray-900" },
				"Sign in to your account"
			)
		),
		_react2["default"].createElement(
			"div",
			{ "class": "mt-10 sm:mx-auto sm:w-full sm:max-w-sm" },
			_react2["default"].createElement(
				"div",
				{ "class": "space-y-6", action: "#", method: "POST" },
				_react2["default"].createElement(
					"div",
					null,
					_react2["default"].createElement(
						"label",
						{ "for": "email", "class": "block text-sm font-medium leading-6 text-gray-900" },
						"Email address"
					),
					_react2["default"].createElement(
						"div",
						{ "class": "mt-2" },
						_react2["default"].createElement("input", { id: "email", name: "email", type: "email", autocomplete: "email", required: true, "class": "block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6" })
					)
				),
				_react2["default"].createElement(
					"div",
					null,
					_react2["default"].createElement(
						"div",
						{ "class": "flex items-center justify-between" },
						_react2["default"].createElement(
							"label",
							{ "for": "password", "class": "block text-sm font-medium leading-6 text-gray-900" },
							"Password"
						),
						_react2["default"].createElement(
							"div",
							{ "class": "text-sm" },
							_react2["default"].createElement(
								"a",
								{ href: "#", "class": "font-semibold text-indigo-600 hover:text-indigo-500" },
								"Forgot password?"
							)
						)
					),
					_react2["default"].createElement(
						"div",
						{ "class": "mt-2" },
						_react2["default"].createElement("input", { id: "password", name: "password", type: "password", autocomplete: "current-password", required: true, "class": "block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6" })
					)
				),
				_react2["default"].createElement(
					"div",
					null,
					_react2["default"].createElement(
						"button",
						{ "class": "flex w-full justify-center rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold leading-6 text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600", onClick: props.signIn },
						"Sign in"
					)
				)
			)
		)
	);
};
exports.SignIn = SignIn;