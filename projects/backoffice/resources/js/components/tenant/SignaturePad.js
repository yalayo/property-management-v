'use strict';

Object.defineProperty(exports, '__esModule', {
  value: true
});

var _slicedToArray = (function () { function sliceIterator(arr, i) { var _arr = []; var _n = true; var _d = false; var _e = undefined; try { for (var _i = arr[Symbol.iterator](), _s; !(_n = (_s = _i.next()).done); _n = true) { _arr.push(_s.value); if (i && _arr.length === i) break; } } catch (err) { _d = true; _e = err; } finally { try { if (!_n && _i['return']) _i['return'](); } finally { if (_d) throw _e; } } return _arr; } return function (arr, i) { if (Array.isArray(arr)) { return arr; } else if (Symbol.iterator in Object(arr)) { return sliceIterator(arr, i); } else { throw new TypeError('Invalid attempt to destructure non-iterable instance'); } }; })();

exports.SignaturePad = SignaturePad;

function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { 'default': obj }; }

var _react = require('react');

var _react2 = _interopRequireDefault(_react);

var _uiButton = require('../ui/button');

var _uiCard = require('../ui/card');

function SignaturePad(_ref) {
  var value = _ref.value;
  var onChange = _ref.onChange;
  var _ref$width = _ref.width;
  var width = _ref$width === undefined ? 500 : _ref$width;
  var _ref$height = _ref.height;
  var height = _ref$height === undefined ? 200 : _ref$height;

  var canvasRef = _react.useRef < HTMLCanvasElement > null;

  var _useState = (0, _react.useState)(false);

  var _useState2 = _slicedToArray(_useState, 2);

  var isDrawing = _useState2[0];
  var setIsDrawing = _useState2[1];

  var _ref2 = _react.useState < CanvasRenderingContext2D | null > null;

  var _ref22 = _slicedToArray(_ref2, 2);

  var ctx = _ref22[0];
  var setCtx = _ref22[1];

  var _useState3 = (0, _react.useState)(false);

  var _useState32 = _slicedToArray(_useState3, 2);

  var signatureExists = _useState32[0];
  var setSignatureExists = _useState32[1];

  // Initialize canvas context
  (0, _react.useEffect)(function () {
    var canvas = canvasRef.current;
    if (canvas) {
      var context = canvas.getContext('2d');
      if (context) {
        context.lineWidth = 2;
        context.lineCap = 'round';
        context.lineJoin = 'round';
        context.strokeStyle = 'black';
        setCtx(context);
      }
    }

    // If there's an existing value, draw it to the canvas
    if (value && canvasRef.current) {
      (function () {
        var img = new Image();
        img.onload = function () {
          if (ctx && canvasRef.current) {
            ctx.drawImage(img, 0, 0);
            setSignatureExists(true);
          }
        };
        img.src = value;
      })();
    }
  }, [ctx, value]);

  // Handle mouse/touch events
  var handleMouseDown = function handleMouseDown(e) {
    if (!ctx) return;

    var canvas = canvasRef.current;
    if (!canvas) return;

    setIsDrawing(true);
    setSignatureExists(true);

    var rect = canvas.getBoundingClientRect();
    var x = e.clientX - rect.left;
    var y = e.clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  var handleMouseMove = function handleMouseMove(e) {
    if (!isDrawing || !ctx) return;

    var canvas = canvasRef.current;
    if (!canvas) return;

    var rect = canvas.getBoundingClientRect();
    var x = e.clientX - rect.left;
    var y = e.clientY - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  var handleMouseUp = function handleMouseUp() {
    if (isDrawing && ctx) {
      ctx.closePath();
      setIsDrawing(false);

      // Convert canvas to data URL and update the form
      if (canvasRef.current) {
        var dataUrl = canvasRef.current.toDataURL('image/png');
        onChange(dataUrl);
      }
    }
  };

  // Handle touch events for mobile
  var handleTouchStart = function handleTouchStart(e) {
    e.preventDefault();
    if (!ctx) return;

    var canvas = canvasRef.current;
    if (!canvas) return;

    setIsDrawing(true);
    setSignatureExists(true);

    var rect = canvas.getBoundingClientRect();
    var touch = e.touches[0];
    var x = touch.clientX - rect.left;
    var y = touch.clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  var handleTouchMove = function handleTouchMove(e) {
    e.preventDefault();
    if (!isDrawing || !ctx) return;

    var canvas = canvasRef.current;
    if (!canvas) return;

    var rect = canvas.getBoundingClientRect();
    var touch = e.touches[0];
    var x = touch.clientX - rect.left;
    var y = touch.clientY - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  var handleTouchEnd = function handleTouchEnd(e) {
    e.preventDefault();
    handleMouseUp();
  };

  // Clear the signature
  var handleClear = function handleClear() {
    if (ctx && canvasRef.current) {
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      setSignatureExists(false);
      onChange('');
    }
  };

  return _react2['default'].createElement(
    'div',
    { className: 'space-y-2' },
    _react2['default'].createElement(
      _uiCard.Card,
      { className: 'p-0 overflow-hidden' },
      _react2['default'].createElement('canvas', {
        ref: canvasRef,
        width: width,
        height: height,
        className: 'border cursor-crosshair touch-none w-full',
        onMouseDown: handleMouseDown,
        onMouseMove: handleMouseMove,
        onMouseUp: handleMouseUp,
        onMouseLeave: handleMouseUp,
        onTouchStart: handleTouchStart,
        onTouchMove: handleTouchMove,
        onTouchEnd: handleTouchEnd
      })
    ),
    _react2['default'].createElement(
      'div',
      { className: 'flex justify-end' },
      _react2['default'].createElement(
        _uiButton.Button,
        {
          type: 'button',
          variant: 'outline',
          size: 'sm',
          onClick: handleClear,
          disabled: !signatureExists
        },
        'Clear Signature'
      )
    )
  );
}