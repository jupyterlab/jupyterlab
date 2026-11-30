#!/bin/bash

# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

set -ex
set -o pipefail

# use a single global cache dir
export YARN_ENABLE_GLOBAL_CACHE=1

# display verbose output for pkg builds run during `jlpm`
export YARN_ENABLE_INLINE_BUILDS=1

# Helper function to wait for a condition with timeout
# Usage: wait_for_condition TIMEOUT_SECONDS COMMAND [ARGS...]
wait_for_condition() {
    local timeout=$1
    shift
    while [[ $timeout -gt 0 ]]; do
        if "$@"; then
            return 0
        fi
        sleep 1
        timeout=$((timeout - 1))
    done
    return 1
}


if [[ $GROUP != nonode && $GROUP != js-* ]]; then
    python -c "from jupyterlab.commands import build_check; build_check()"
fi


if [[ $GROUP == python ]]; then
    export JUPYTERLAB_DIR="${HOME}/share/jupyter/lab/"
    mkdir -p "${JUPYTERLAB_DIR}"

    # the env var ensures that `yarn.lock` in app dir does not change on a simple `jupyter lab build` call
    YARN_ENABLE_IMMUTABLE_INSTALLS=1 jupyter lab build --debug --minimize=False

    # Run the python tests
    python -m pytest -n 3 --dist loadgroup
fi


if [[ $GROUP == js* ]]; then

    if [[ $GROUP == js-shard ]]; then
        # One of the JS_SHARDS parts of the packages that have tests, assigned
        # on its own line so that a failure of the script stops the job
        SHARD_PKGS=$(python scripts/ci_js_shard.py "${JS_SHARD}" "${JS_SHARDS}")
        read -ra PKGS <<< "${SHARD_PKGS}"
        if [[ ${#PKGS[@]} -eq 0 ]]; then
            echo "::error title=JS tests::Shard ${JS_SHARD} of ${JS_SHARDS} has no package to test"
            exit 1
        fi
    else
        # extract the group name
        PKGS=("${GROUP#*-}")
    fi

    export FORCE_COLOR=1
    CMD="jlpm test:cov"

    # List the packages that the tests of a package load, including those that
    # its test project does not reference, relative to the packages folder
    test_projects() {
        local deps
        deps=$(cd "packages/$1" && python ../../scripts/ci_js_test_projects.py "$1") || return 1
        read -ra deps <<< "${deps}"
        echo "${deps[@]/#/../$1/}"
    }

    # Build what the tests of all the packages load in one TypeScript process,
    # which reads the declarations that the packages share once. `tsc -b` orders
    # projects only by their references, so the test projects come last.
    build_all() {
        local pkg deps all=() tests=()
        for pkg in "${PKGS[@]}"; do
            deps=$(test_projects "${pkg}") || return 1
            read -ra deps <<< "${deps}"
            all+=("${deps[@]}")
            tests+=("../${pkg}/tsconfig.test.json")
        done
        (cd "packages/${PKGS[0]}" && jlpm tsc -b "${all[@]}" "${tests[@]}")
    }

    # Build a package and what its tests load, unless build_all did, then run
    # its tests
    test_package() {
        if [[ -z ${BUILT} ]]; then
            local deps
            deps=$(cd ../.. && test_projects "$1") || return 1
            read -ra deps <<< "${deps}"
            jlpm tsc -b "${deps[@]}" && jlpm build:test || return 1
        elif [[ $(python -c "import json; print(json.load(open('package.json'))['scripts']['build:test'])") \
                != "tsc --build tsconfig.test.json" ]]; then
            # The script does more than build_all did, such as generating a parser
            jlpm build:test || return 1
        fi
        $CMD || $CMD || $CMD
    }

    # After a failure, each package builds on its own, to report which ones fail
    echo "::group::Build the packages that the tests load"
    BUILT=
    if build_all; then
        BUILT=1
    fi
    echo "::endgroup::"

    SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"
    printf '| Package | Result | Seconds |\n| --- | --- | --: |\n' >> "${SUMMARY}"
    FAILED=()
    for PKG in "${PKGS[@]}"; do
        echo "::group::Test ${PKG}"
        pushd "packages/${PKG}"
        SECONDS=0
        if test_package "${PKG}"; then
            RESULT=passed
        else
            RESULT=failed
            FAILED+=("${PKG}")
        fi
        # The packages tested next in a shard load the build of this one
        if [[ $GROUP != js-shard ]]; then
            jlpm clean
        fi
        popd
        echo "::endgroup::"
        echo "| ${PKG} | ${RESULT} | ${SECONDS} |" >> "${SUMMARY}"
    done

    if [[ ${#FAILED[@]} -gt 0 ]]; then
        echo "::error title=JS tests::Tests failed in: ${FAILED[*]}"
        exit 1
    fi
fi


if [[ $GROUP == docs ]]; then
    # Build the docs (includes API docs)
    python -m pip install --group docs
    pushd docs
    make html
    make shellcheck
    popd
fi


if [[ $GROUP == integrity ]]; then
    # Run the integrity script first
    jlpm integrity --force
    # Validate the project
    jlpm --immutable  --immutable-cache
    # Here we should not be stringent as yarn may clean
    # output of `yarn-berry-deduplicate`
    jlpm deduplicate
    if [[ "$(git status --porcelain | wc -l | sed -e "s/^[[:space:]]*//" -e "s/[[:space:]]*$//")" != "0" ]]; then
        git status
        git diff
        exit 1
    fi
    # Run a browser check in dev mode
    jlpm build
    python -m jupyterlab.browser_check --dev-mode
fi


if [[ $GROUP == lint ]]; then
    # Lint our files.
    jlpm prettier:check || (echo 'Please run `jlpm prettier` locally and push changes' && exit 1)
    jlpm eslint:check || (echo 'Please run `jlpm eslint` locally and push changes' && exit 1)
    jlpm eslint:check:typed || (echo echo 'Please run `jlpm eslint:typed` locally and push changes' && exit 1)
    jlpm stylelint:check || (echo 'Please run `jlpm stylelint` locally and push changes' && exit 1)
    jlpm shellcheck || (echo 'Please run `jlpm shellcheck` locally and push changes' && exit 1)

    # Python checks
    ruff format .
    ruff check .
    python -m mypy
    pipx run 'validate-pyproject[all]' pyproject.toml
fi


if [[ $GROUP == integrity2 ]]; then
    # Run the integrity script to link binary files
    jlpm integrity

    # Build the packages individually.
    jlpm build:src

    # Make sure we can build for release
    jlpm build:dev:prod:release

    # Make sure we have CSS that can be converted with postcss
    jlpm dlx -p postcss -p postcss-cli postcss packages/**/style/*.css --dir /tmp --config scripts/postcss.config.js

    # run twine check on the python build assets.
    # this must be done before altering any versions below.
    python -m pip install -U twine wheel build
    python -m build .
    twine check dist/*

fi


if [[ $GROUP == integrity3 ]]; then
    # Make sure we can bump the version
    # This must be done at the end so as not to interfere
    # with the other checks
    git config --global user.email "you@example.com"
    git config --global user.name "CI"
    git config --global core.hooksPath /dev/null
    git stash
    git checkout -b commit_${BUILD_SOURCEVERSION}
    git clean -df
    jlpm bumpversion minor
    jlpm bumpversion major
    jlpm bumpversion release # switch to beta
    jlpm bumpversion release # switch to rc
    jlpm bumpversion build
    jlpm bumpversion next
    VERSION=$(hatch version)
    if [[ $VERSION != *rc2 ]]; then exit 1; fi
    JS_VERSION=$(node -p "require('./packages/application/package.json').version")
    if [[ $JS_VERSION != *-rc.2 ]]; then exit 1; fi

    # make sure we can patch release
    jlpm bumpversion release # switch to final
    jlpm bumpversion patch
    jlpm bumpversion next

    # make sure we can bump major JS releases
    jlpm bumpversion minor
    jlpm bump:js:major console
    jlpm bump:js:major console notebook

    # Make sure that a prepublish would include the proper files.
    jlpm prepublish:check
fi


if [[ $GROUP == release_test ]]; then
    # bump the version
    git checkout -b test HEAD
    git config --global core.hooksPath /dev/null
    jlpm bumpversion next

    # Use verdaccio during publish
    node buildutils/lib/local-repository.js start
    npm whoami

    jlpm publish:js
    jlpm prepare:python-release
    cat jupyterlab/staging/package.json

    ./scripts/release_test.sh
    node buildutils/lib/local-repository.js stop

    # Drop the packages fetched from verdaccio so the saved yarn cache
    # cannot serve them to a later run in place of freshly built ones.
    YARN_CACHE_DIR="$(jlpm config get cacheFolder)"
    rm -f "${YARN_CACHE_DIR:?}"/@jupyterlab-*
fi


if [[ $GROUP == examples ]]; then
    # Run the integrity script to link binary files
    jlpm integrity

    # Build the examples.
    jlpm build:packages
    jlpm build:examples
    # The browser-require example test serves this bundle in place of unpkg.
    (cd packages/services && jlpm build:all)

    # Test the examples
    jlpm test:examples
fi


if [[ $GROUP == usage ]]; then
    # Run the integrity script to link binary files
    jlpm integrity

    # Test the cli apps.
    jupyter lab clean --debug
    jupyter lab build --debug
    jupyter lab path --debug
    pushd jupyterlab/tests/mock_packages
    jupyter labextension link mimeextension --no-build --debug
    jupyter labextension unlink mimeextension --no-build --debug
    jupyter labextension link mimeextension --no-build --debug
    jupyter labextension unlink  @jupyterlab/mock-mime-extension --no-build --debug

    # Test with a source package install
    jupyter labextension install mimeextension --debug
    jupyter labextension list --debug
    jupyter labextension list 1>labextensions 2>&1
    cat labextensions | grep "@jupyterlab/mock-mime-extension.*enabled.*OK"
    python -m jupyterlab.browser_check
    jupyter labextension disable @jupyterlab/mock-mime-extension --debug
    jupyter labextension enable @jupyterlab/mock-mime-extension --debug
    jupyter labextension uninstall @jupyterlab/mock-mime-extension --no-build --debug

    # Test enable/disable and uninstall/install a core package
    jupyter labextension disable @jupyterlab/notebook-extension --debug
    jupyter labextension uninstall @jupyterlab/notebook-extension --no-build --debug
    jupyter labextension list 1>labextensions 2>&1
    cat labextensions | grep "Uninstalled core extensions:"
    jupyter labextension install @jupyterlab/notebook-extension --no-build --debug
    jupyter labextension enable @jupyterlab/notebook-extension --debug

    # Test enable/disable on system level
    JUPYTER_BIN=$(which jupyter)
    sudo $JUPYTER_BIN labextension disable @jupyterlab/console-extension --level system --debug
    sudo $JUPYTER_BIN labextension list 1>labextensions 2>&1 --debug
    cat labextensions | grep "@jupyterlab/console-extension (all plugins)"
    sudo $JUPYTER_BIN labextension enable @jupyterlab/console-extension --level system --debug
    sudo $JUPYTER_BIN labextension list 1>labextensions 2>&1 --debug
    ! cat labextensions | grep -L "@jupyterlab/console-extension (all plugins)"

    # Test locking at higher level
    jupyter labextension enable @jupyterlab/notebook-extension --level sys_prefix
    jupyter labextension lock @jupyterlab/notebook-extension --level sys_prefix
    jupyter labextension disable @jupyterlab/notebook-extension --level user 2>&1 | grep "Extension locked at a higher level, cannot toggle status"
    jupyter labextension unlock @jupyterlab/notebook-extension --level sys_prefix
    jupyter labextension disable @jupyterlab/notebook-extension --level user
    USER_PAGE_CONFIG=$(jupyter --config-dir)/labconfig/page_config.json
    cat $USER_PAGE_CONFIG | grep "\"@jupyterlab/notebook-extension\": true"
    jupyter labextension enable @jupyterlab/notebook-extension --level user
    cat $USER_PAGE_CONFIG | grep "\"@jupyterlab/notebook-extension\": false"

    # Test all-plugin lock configuration reaches the plugin manager API
    LOCK_LOG="/tmp/jupyter_lock_log_$$.txt"
    jupyter lab \
        --no-browser \
        --ServerApp.ip=127.0.0.1 \
        --ServerApp.port=9988 \
        --ServerApp.port_retries=0 \
        --ServerApp.token='' \
        --ServerApp.password='' \
        --LabApp.lock_all_plugins=True \
        > "$LOCK_LOG" 2>&1 &
    TASK_PID=$!
    if wait_for_condition 60 grep -q 'is running at:' "$LOCK_LOG"; then
        if ! curl -fsS http://127.0.0.1:9988/lab/api/plugins | grep '"allLocked": true'; then
            cat "$LOCK_LOG"
            kill "$TASK_PID"
            wait "$TASK_PID" || true
            rm -f "$LOCK_LOG"
            exit 1
        fi
    else
        echo "Server failed to start within 60 seconds"
        cat "$LOCK_LOG"
        rm -f "$LOCK_LOG"
        exit 1
    fi
    kill "$TASK_PID"
    wait "$TASK_PID" || true
    rm -f "$LOCK_LOG"

    # Test with a prebuilt install
    jupyter-builder develop extension --debug
    jupyter-builder build extension

    # Test develop script with hyphens and underscores in the module name
    python -m pip install -e test-hyphens
    jupyter-builder develop test-hyphens --overwrite --debug
    python -m pip install -e test_no_hyphens
    jupyter-builder develop test_no_hyphens --overwrite --debug
    python -m pip install -e test-hyphens-underscore
    jupyter-builder develop test-hyphens-underscore --overwrite --debug

    python -m jupyterlab.browser_check
    jupyter labextension list 1>labextensions 2>&1
    cat labextensions | grep "@jupyterlab/mock-extension.*enabled.*OK"
    jupyter-builder build extension --static-url /foo/
    jupyter-builder build extension --core-package-file ../../../examples/federated/core_package/package.json
    jupyter labextension disable @jupyterlab/mock-extension --debug
    jupyter labextension enable @jupyterlab/mock-extension --debug
    jupyter labextension uninstall @jupyterlab/mock-extension --debug
    jupyter labextension list 1>labextensions 2>&1
    # check the federated extension is still listed after jupyter labextension uninstall
    cat labextensions | grep -q "mock-extension"
    # build it again without a static-url to avoid causing errors
    jupyter-builder build extension

    # Test with a service manager extension
    python -m pip install -e service-manager-extension
    jupyter-builder develop service-manager-extension --overwrite --debug
    jupyter labextension list 1>labextensions 2>&1
    cat labextensions | grep "@jupyterlab/mock-service-manager-extension.*enabled.*OK"
    python -m jupyterlab.browser_check

    popd

    jupyter lab workspaces export > workspace.json --debug
    jupyter lab workspaces import --name newspace workspace.json --debug
    jupyter lab workspaces export newspace > newspace.json --debug
    rm workspace.json newspace.json

    # Make sure we can call help on all the cli apps.
    jupyter lab -h
    jupyter lab build -h
    jupyter lab clean -h
    jupyter lab path -h
    jupyter labextension link -h
    jupyter labextension unlink -h
    jupyter labextension install -h
    jupyter labextension uninstall -h
    jupyter labextension list -h
    jupyter labextension enable -h
    jupyter labextension disable -h

    # Test cli tools
    jlpm get:dependency mocha
    jlpm update:dependency mocha
    jlpm remove:dependency mocha
    jlpm get:dependency @jupyterlab/buildutils
    jlpm get:dependency typescript
    jlpm get:dependency react-native

    # Use the extension upgrade script
    python -m pip install .[upgrade-extension]
    python -m jupyterlab.upgrade_extension --no-input jupyterlab/tests/mock_packages/extension
fi


if [[ $GROUP == usage2 ]]; then

    ## Test app directory support being a symlink
    mkdir tmp
    pushd tmp
    mkdir real_app_dir
    ln -s real_app_dir link_app_dir
    # verify that app directory is resolved
    env JUPYTERLAB_DIR=./link_app_dir jupyter lab path | grep real_app_dir
    popd

    # Make sure we can successfully load the dev app.
    python -m jupyterlab.browser_check --dev-mode

    # Make sure core mode works
    jlpm build:core
    # Make sure we have a final released version of JupyterLab server
    python -m jupyterlab.browser_check --core-mode

    # Make sure we can run the built app.
    jupyter labextension install ./jupyterlab/tests/mock_packages/extension --debug
    python -m jupyterlab.browser_check
    jupyter labextension list --debug

    # Make sure we can run watch mode with no built application
    jupyter lab clean
    python -m jupyterlab.browser_check --watch

    # Make sure we can non-dev install.
    TEST_INSTALL_PATH="${HOME}/test_install"
    virtualenv -p "$(command -v python3)" "$TEST_INSTALL_PATH"
    "$TEST_INSTALL_PATH"/bin/pip install -q ".[dev,test]"  # this populates <sys_prefix>/share/jupyter/lab

    "$TEST_INSTALL_PATH"/bin/jupyter server extension list 1>serverextensions 2>&1
    cat serverextensions
    cat serverextensions | grep -i "jupyterlab.*enabled"
    cat serverextensions | grep -i "jupyterlab.*OK"

    "$TEST_INSTALL_PATH"/bin/python -m jupyterlab.browser_check
    # Make sure we can run the build
    "$TEST_INSTALL_PATH"/bin/jupyter lab build

    # Make sure we can start and kill the lab server
    "$TEST_INSTALL_PATH"/bin/jupyter lab --no-browser > /tmp/jupyter_log_$$.txt 2>&1 &
    TASK_PID=$!
    if wait_for_condition 60 grep -q 'is running at:' /tmp/jupyter_log_$$.txt; then
        echo "Server started successfully"
    else
        echo "Server failed to start within 60 seconds"
        cat /tmp/jupyter_log_$$.txt
        rm -f /tmp/jupyter_log_$$.txt
        exit 1
    fi
    kill $TASK_PID
    wait $TASK_PID
    rm -f /tmp/jupyter_log_$$.txt

    # Check the labhubapp
    # Test that the labhubapp fails to start if jupyterhub is not installed
    # and provides a helpful error message.
    ("$TEST_INSTALL_PATH"/bin/jupyter-labhub 2>&1 || true) | tee labhub.log
    grep -q "JupyterHub is not installed" labhub.log || exit 1
    # Install jupyterhub and test that the labhubapp starts successfully.
    "$TEST_INSTALL_PATH"/bin/pip install jupyterhub
    export JUPYTERHUB_API_TOKEN="mock_token"
    "$TEST_INSTALL_PATH"/bin/jupyter-labhub --HubOAuth.oauth_client_id="mock_id" &
    TASK_PID=$!
    unset JUPYTERHUB_API_TOKEN
    # Make sure the task is running
    ps -p $TASK_PID || exit 1
    sleep 5
    kill $TASK_PID

    # Make sure we can clean various bits of the app dir
    jupyter lab clean
    jupyter lab clean --extensions
    jupyter lab clean --settings
    jupyter lab clean --static
    jupyter lab clean --all
fi


if [[ $GROUP == splice_source ]]; then
    # Run the integrity script to link binary files
    jlpm integrity

    jupyter lab build --minimize=False --debug --dev-build=True --splice-source
    jupyter lab --version > version.txt
    cat version.txt
    cat version.txt | grep -q "spliced"
    python -m jupyterlab.browser_check

    cd jupyterlab/tests/mock_packages/mimeextension
    jupyter labextension install .
    python -m jupyterlab.browser_check

    jupyter lab --version > version.txt
    cat version.txt
    cat version.txt | grep -q "spliced"

    jupyter lab clean --all
    jupyter lab --version > version.txt
    cat version.txt
    cat version.txt | grep -q "spliced" && exit 1

    jupyter labextension install --splice-source .
    jupyter lab --version > version.txt
    cat version.txt | grep -q "spliced"
    python -m jupyterlab.browser_check
fi


if [[ $GROUP == interop ]]; then
    cd jupyterlab/tests/mock_packages/interop

    # Install a source extension that depends on a prebuilt extension
    pushd token
    jupyter labextension link . --no-build
    popd
    pushd provider
    jupyter-builder build .
    python -m pip install .
    popd
    pushd consumer
    jupyter labextension install .
    popd
    jupyter labextension list 1>labextensions 2>&1
    cat labextensions | grep -q "@jupyterlab/mock-consumer.*OK"
    cat labextensions | grep -q "@jupyterlab/mock-provider.*OK"

    python -m jupyterlab.browser_check

    # Clear install
    pip uninstall -y jlab_mock_provider
    jupyter lab clean --all

    # Install a prebuilt extension that depends on a source extension
    pushd token
    jupyter labextension link . --no-build
    popd
    pushd provider
    jupyter labextension install .
    popd
    pushd consumer
    jupyter-builder build .
    python -m pip install .
    popd
    jupyter labextension list 1>labextensions 2>&1
    cat labextensions | grep -q "@jupyterlab/mock-consumer.*OK"
    cat labextensions | grep -q "@jupyterlab/mock-provider.*OK"
    python -m jupyterlab.browser_check

    # Clear install
    pip uninstall -y jlab_mock_consumer
    jupyter lab clean --all

    # Install the mock consumer as a source extension and as a
    # prebuilt extension to test shadowing
    pushd token
    jupyter labextension link . --no-build
    popd
    pushd provider
    jupyter labextension install . --no-build
    popd
    pushd consumer
    # Need to install source first because it would get ignored
    # if installed after
    jupyter labextension install .
    jupyter-builder build .
    python -m pip install .
    popd
    jupyter labextension list 1>labextensions 2>&1
    cat labextensions | grep -q "@jupyterlab/mock-consumer.*OK"
    cat labextensions | grep -q "@jupyterlab/mock-provider.*OK"
    python -m jupyterlab.browser_check
fi

if [[ $GROUP == nonode ]]; then
    # Make sure we can install the wheel
    virtualenv -p "$(command -v python3)" test_install
    ./test_install/bin/pip install -v --pre --no-cache-dir --no-deps jupyterlab --no-index --find-links=dist  # Install latest jupyterlab
    ./test_install/bin/pip install jupyterlab  # Install jupyterlab dependencies
    ./test_install/bin/python -m jupyterlab.browser_check --no-browser-test

    # Make sure we can start and kill the lab server
    ./test_install/bin/jupyter lab --no-browser > /tmp/jupyter_log_$$.txt 2>&1 &
    TASK_PID=$!
    if wait_for_condition 60 grep -q 'is running at:' /tmp/jupyter_log_$$.txt; then
        echo "Server started successfully"
    else
        echo "Server failed to start within 60 seconds"
        cat /tmp/jupyter_log_$$.txt
        rm -f /tmp/jupyter_log_$$.txt
        exit 1
    fi
    kill $TASK_PID
    wait $TASK_PID
    rm -f /tmp/jupyter_log_$$.txt

    # Make sure we can install the tarball
    virtualenv -p "$(command -v python3)" test_sdist
    ./test_sdist/bin/pip install dist/*.tar.gz
    ./test_sdist/bin/python -m jupyterlab.browser_check --no-browser-test
fi
