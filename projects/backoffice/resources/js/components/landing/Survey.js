"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});

var _slicedToArray = (function () { function sliceIterator(arr, i) { var _arr = []; var _n = true; var _d = false; var _e = undefined; try { for (var _i = arr[Symbol.iterator](), _s; !(_n = (_s = _i.next()).done); _n = true) { _arr.push(_s.value); if (i && _arr.length === i) break; } } catch (err) { _d = true; _e = err; } finally { try { if (!_n && _i["return"]) _i["return"](); } finally { if (_d) throw _e; } } return _arr; } return function (arr, i) { if (Array.isArray(arr)) { return arr; } else if (Symbol.iterator in Object(arr)) { return sliceIterator(arr, i); } else { throw new TypeError("Invalid attempt to destructure non-iterable instance"); } }; })();

exports["default"] = Survey;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { "default": obj }; }

var _react = require("react");

var _react2 = _interopRequireDefault(_react);

var _reactI18next = require("react-i18next");

var _uiButton = require("../ui/button");

var _uiInput = require("../ui/input");

var _uiCard = require("../ui/card");

var _uiRadioGroup = require("../ui/radio-group");

var _uiLabel = require("../ui/label");

var _uiProgress = require("../ui/progress");

var _lucideReact = require("lucide-react");

function Survey(props) {
  var _useTranslation = (0, _reactI18next.useTranslation)("landing");

  var t = _useTranslation.t;

  var _useState = (0, _react.useState)(false);

  var _useState2 = _slicedToArray(_useState, 2);

  var isLastQuestion = _useState2[0];
  var setIsLastQuestion = _useState2[1];

  var questions = props.questions;
  var currentQuestionIndex = props.currentQuestionIndex;
  var currentQuestionResponse = props.currentQuestionResponse;
  var showEmailForm = props.showEmailForm;
  var isEmailFormPending = props.isEmailFormPending;
  var isLoading = props.isLoading;
  var error = props.error;

  (0, _react.useEffect)(function () {
    if (questions && questions.length > 0) {
      setIsLastQuestion(currentQuestionIndex === questions.length - 1);
    }
  }, [currentQuestionIndex, questions]);

  var handleAnswerSelection = props.handleAnswerSelection;
  var handleNext = props.handleNext;
  var handlePrevious = props.handlePrevious;
  var handleSubmit = props.handleSubmit;

  if (isLoading) {
    return _react2["default"].createElement(
      "div",
      { id: "survey" },
      _react2["default"].createElement(
        _uiCard.Card,
        { className: "w-full max-w-3xl mx-auto shadow-lg" },
        _react2["default"].createElement(
          _uiCard.CardHeader,
          { className: "text-center" },
          _react2["default"].createElement(
            _uiCard.CardTitle,
            { className: "text-2xl font-bold" },
            t("survey.title")
          ),
          _react2["default"].createElement(
            _uiCard.CardDescription,
            null,
            t("survey.loadingDesc")
          )
        ),
        _react2["default"].createElement(
          _uiCard.CardContent,
          { className: "py-8 flex justify-center" },
          _react2["default"].createElement("div", { className: "animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" })
        )
      )
    );
  }

  if (error) {
    return _react2["default"].createElement(
      "div",
      { id: "survey" },
      _react2["default"].createElement(
        _uiCard.Card,
        { className: "w-full max-w-3xl mx-auto shadow-lg" },
        _react2["default"].createElement(
          _uiCard.CardHeader,
          { className: "text-center" },
          _react2["default"].createElement(
            _uiCard.CardTitle,
            { className: "text-2xl font-bold text-destructive" },
            t("survey.errorTitle")
          ),
          _react2["default"].createElement(
            _uiCard.CardDescription,
            null,
            t("survey.errorDesc")
          )
        )
      )
    );
  }

  var progressPercentage = questions ? Math.round((currentQuestionIndex + (showEmailForm ? 1 : 0)) / questions.length * 100) : 0;

  return _react2["default"].createElement(
    "div",
    { id: "survey" },
    _react2["default"].createElement(
      "div",
      { className: "max-w-4xl mx-auto space-y-8" },
      _react2["default"].createElement(
        "div",
        { className: "text-center space-y-4" },
        _react2["default"].createElement(
          "div",
          { className: "inline-flex items-center justify-center p-3 bg-primary-50 rounded-full" },
          _react2["default"].createElement(_lucideReact.ClipboardCheck, { className: "h-8 w-8 text-primary" })
        ),
        _react2["default"].createElement(
          "h2",
          { className: "text-3xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-primary to-indigo-500" },
          t("survey.title")
        ),
        _react2["default"].createElement(
          "p",
          { className: "text-lg text-slate-600 max-w-2xl mx-auto" },
          t("survey.subtitle")
        )
      ),
      _react2["default"].createElement(
        _uiCard.Card,
        { className: "shadow-xl border-slate-200" },
        _react2["default"].createElement(
          _uiCard.CardHeader,
          { className: "pb-4" },
          _react2["default"].createElement(
            "div",
            { className: "mb-2" },
            _react2["default"].createElement(
              "div",
              { className: "flex items-center justify-between mb-2" },
              !showEmailForm && questions && _react2["default"].createElement(
                "span",
                { className: "text-sm font-medium text-slate-600" },
                t("survey.questionOf", { current: currentQuestionIndex + 1, total: questions.length })
              ),
              showEmailForm && _react2["default"].createElement(
                "span",
                { className: "text-sm font-medium text-slate-600" },
                t("survey.finalStep")
              ),
              _react2["default"].createElement(
                "span",
                { className: "text-sm font-medium text-slate-600" },
                progressPercentage,
                "%"
              )
            ),
            _react2["default"].createElement(_uiProgress.Progress, { value: progressPercentage, className: "h-2.5" })
          )
        ),
        _react2["default"].createElement(
          _uiCard.CardContent,
          { className: "pt-2 px-6 pb-6" },
          !showEmailForm && questions && questions[currentQuestionIndex] && _react2["default"].createElement(
            "div",
            { className: "survey-question" },
            _react2["default"].createElement(
              "h3",
              { className: "text-xl font-medium leading-7 text-slate-900 mb-6" },
              questions[currentQuestionIndex].text
            ),
            _react2["default"].createElement(
              "div",
              { className: "space-y-5" },
              _react2["default"].createElement(
                _uiRadioGroup.RadioGroup,
                {
                  value: currentQuestionResponse.toString() || undefined,
                  onValueChange: function (value) {
                    return handleAnswerSelection(value === "true");
                  },
                  className: "space-y-4"
                },
                _react2["default"].createElement(
                  "div",
                  { className: "flex items-start space-x-3 border border-slate-200 rounded-lg p-4 hover:bg-slate-50 transition-colors" },
                  _react2["default"].createElement(_uiRadioGroup.RadioGroupItem, { value: "true", id: "yes", className: "mt-1" }),
                  _react2["default"].createElement(
                    "div",
                    null,
                    _react2["default"].createElement(
                      _uiLabel.Label,
                      { htmlFor: "yes", className: "text-base font-medium" },
                      t("survey.yes")
                    ),
                    _react2["default"].createElement(
                      "p",
                      { className: "text-sm text-slate-500 mt-1" },
                      t("survey.yesDesc")
                    )
                  )
                ),
                _react2["default"].createElement(
                  "div",
                  { className: "flex items-start space-x-3 border border-slate-200 rounded-lg p-4 hover:bg-slate-50 transition-colors" },
                  _react2["default"].createElement(_uiRadioGroup.RadioGroupItem, { value: "false", id: "no", className: "mt-1" }),
                  _react2["default"].createElement(
                    "div",
                    null,
                    _react2["default"].createElement(
                      _uiLabel.Label,
                      { htmlFor: "no", className: "text-base font-medium" },
                      t("survey.no")
                    ),
                    _react2["default"].createElement(
                      "p",
                      { className: "text-sm text-slate-500 mt-1" },
                      t("survey.noDesc")
                    )
                  )
                )
              )
            )
          ),
          showEmailForm && _react2["default"].createElement(
            "div",
            { className: "space-y-6" },
            _react2["default"].createElement(
              "div",
              { className: "text-center" },
              _react2["default"].createElement(
                "div",
                { className: "inline-flex items-center justify-center p-2 bg-green-100 rounded-full mb-4" },
                _react2["default"].createElement(_lucideReact.CheckCircle, { className: "h-8 w-8 text-green-600" })
              ),
              _react2["default"].createElement(
                "h3",
                { className: "text-xl font-bold text-slate-900" },
                t("survey.thankYou")
              ),
              _react2["default"].createElement(
                "p",
                { className: "mt-2 text-slate-500" },
                t("survey.enterEmail")
              )
            ),
            _react2["default"].createElement(
              "div",
              null,
              _react2["default"].createElement(
                "div",
                { className: "space-y-4" },
                _react2["default"].createElement(
                  "div",
                  null,
                  _react2["default"].createElement(
                    _uiLabel.Label,
                    { htmlFor: "email", className: "text-sm font-medium" },
                    t("survey.emailLabel")
                  ),
                  _react2["default"].createElement(_uiInput.Input, {
                    type: "email",
                    id: "email",
                    placeholder: "you@example.com",
                    value: props.email,
                    onChange: props.onChangeEmail,
                    className: "mt-1"
                  })
                ),
                _react2["default"].createElement(
                  "div",
                  null,
                  _react2["default"].createElement(
                    "p",
                    { className: "text-xs text-slate-500" },
                    t("survey.agreement")
                  )
                )
              )
            )
          )
        ),
        _react2["default"].createElement(
          _uiCard.CardFooter,
          { className: "px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-between" },
          _react2["default"].createElement(
            _uiButton.Button,
            {
              type: "button",
              variant: "outline",
              onClick: handlePrevious,
              disabled: currentQuestionIndex === 0 && !showEmailForm,
              className: "text-slate-700",
              size: "sm"
            },
            _react2["default"].createElement(_lucideReact.ChevronLeft, { className: "h-4 w-4 mr-1" }),
            t("survey.previous")
          ),
          !showEmailForm ? _react2["default"].createElement(
            _uiButton.Button,
            {
              type: "button",
              onClick: handleNext,
              size: "sm"
            },
            isLastQuestion ? t("survey.completeSurvey") : t("survey.nextQuestion"),
            _react2["default"].createElement(_lucideReact.ChevronRight, { className: "h-4 w-4 ml-1" })
          ) : _react2["default"].createElement(
            _uiButton.Button,
            {
              onClick: handleSubmit,
              disabled: isEmailFormPending,
              size: "sm"
            },
            isEmailFormPending ? t("survey.submitting") : t("survey.joinWaitingList")
          )
        )
      )
    )
  );
}

module.exports = exports["default"];
/* Survey questions */ /* Email form */ /* Navigation buttons */