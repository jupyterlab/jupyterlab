/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

const path = require('path');
const rspack = require('@rspack/core');

const emptyLoader = path.resolve(__dirname, 'empty-loader.js');

module.exports = {
  entry: './raw.js',
  output: {
    filename: 'index.js',
    path: path.resolve(__dirname, 'style'),
    hashFunction: 'xxhash64'
  },
  plugins: [new rspack.CssExtractRspackPlugin({ filename: 'index.css' })],
  experiments: { css: false },
  module: {
    rules: [
      {
        test: /\.css$/i,
        use: [rspack.CssExtractRspackPlugin.loader, 'css-loader'],
        type: 'javascript/auto'
      },
      {
        test: /\.svg(\?v=\d+\.\d+\.\d+)?$/,
        type: 'asset/inline'
      },
      {
        test: /\.(jpg|png|gif)$/,
        use: emptyLoader
      },
      {
        test: /\.woff2(\?v=\d+\.\d+\.\d+)?$/,
        use: emptyLoader
      },
      {
        test: /\.woff(\?v=\d+\.\d+\.\d+)?$/,
        use: emptyLoader
      },
      {
        test: /\.ttf(\?v=\d+\.\d+\.\d+)?$/,
        use: emptyLoader
      },
      {
        test: /\.eot(\?v=\d+\.\d+\.\d+)?$/,
        use: emptyLoader
      }
    ]
  }
};
