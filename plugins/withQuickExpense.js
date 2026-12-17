const { IOSConfig, withInfoPlist, withXcodeProject } = require('@expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

module.exports = function withQuickExpense(config) {
    config = withInfoPlist(config, ({ modResults, ...rest }) => {
        modResults.SplittyAPIURL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
        modResults.SplittyPublicAPIKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
        return { modResults, ...rest };
    });

    return withXcodeProject(config, config => {
        const { modResults: project, modRequest } = config;
        const name = modRequest.projectName;
        const file = 'QuickExpense.swift';
        fs.copyFileSync(
            path.join(__dirname, 'quick-expense', file),
            path.join(modRequest.platformProjectRoot, name, file),
        );
        if (!project.hasFile(path.join(name, file))) {
            IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
                filepath: path.join(name, file),
                groupName: name,
                project,
            });
        }
        return config;
    });
};
