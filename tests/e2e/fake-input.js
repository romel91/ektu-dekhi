// Loaded into the app by the tests (NODE_OPTIONS=--require): records mouse and keyboard calls instead of doing them.
const Module = require('module');
const fs = require('fs');

const load = Module._load;
Module._load = function (name, ...rest) {
  const loaded = load.call(this, name, ...rest);
  if (name !== 'koffi' || !process.env.FAKE_INPUT) return loaded;
  return {
    ...loaded,
    load: library => {
      const real = loaded.load(library);
      return {
        func(signature) {
          if (/ SendInput\(/.test(signature)) {
            return (count, input) => {
              // The test puts this file there to play a Windows call that does not come back.
              if (fs.existsSync(process.env.FAKE_INPUT + '.block')) {
                fs.unlinkSync(process.env.FAKE_INPUT + '.block');
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);
              }
              fs.appendFileSync(process.env.FAKE_INPUT, `${Date.now()} ${input.toString('hex')}\n`);
              return count;
            };
          }
          if (/SetSystemCursor|SystemParametersInfoW/.test(signature)) return () => true;
          return real.func(signature);
        },
      };
    },
  };
};
