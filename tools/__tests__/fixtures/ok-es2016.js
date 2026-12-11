var list = [1, 2, 3];
var doubled = list.map(function (n) {
  return n ** 2;
});
var text = 'step-' + doubled.length;
function join() {
  var args = Array.prototype.slice.call(arguments);
  return args.join('-');
}
console.log(text, join(1, 2));
